-- Recruiters' job postings (roadmap 4.2, ADR 0012). A posting lives here
-- (draft, published, closed); while it is published and its company is
-- approved, a copy sits in public.jobs as source "hyperlynx" with the
-- Affiliated tag, so the feed, embeddings and matching treat it like any
-- other job. Triggers keep the copy in step. apps/api writes postings (service
-- role) after checking the recruiter's company; recruiters read their own.

create table public.job_postings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  status text not null default 'draft' check (status in ('draft', 'published', 'closed')),
  title text not null check (char_length(title) between 1 and 200),
  employment_type text not null check (employment_type in
    ('full_time', 'part_time', 'contract', 'internship', 'temporary')),
  field text not null check (field in (
    'cybersecurity', 'software', 'data_ai', 'cloud_devops', 'product_project', 'marketing',
    'sales', 'finance', 'hr', 'operations', 'design', 'core_engineering', 'healthcare',
    'customer_support', 'hospitality', 'education', 'other'
  )),
  seniority text not null check (seniority in ('entry', 'mid', 'senior')),
  -- ISO 3166-1 alpha-2; may be empty only for remote jobs open to many countries.
  country text check (country ~ '^[A-Z]{2}$'),
  city text check (char_length(city) <= 120),
  remote boolean not null default false,
  salary_min numeric check (salary_min >= 0 and salary_min < 1000000000),
  salary_max numeric check (salary_max >= 0 and salary_max < 1000000000),
  salary_currency text check (salary_currency ~ '^[A-Z]{3}$'),
  salary_period text check (salary_period in ('month', 'year')),
  -- Plain text: paragraphs, "- " bullet lines, short lines ending in ":" as headings.
  description text not null default '' check (char_length(description) <= 20000),
  deadline date,
  -- Up to three questions candidates answer when they apply (4.3).
  screening_questions jsonb not null default '[]'::jsonb check (
    jsonb_typeof(screening_questions) = 'array' and jsonb_array_length(screening_questions) <= 3
  ),
  -- Enforced once job interviews exist (roadmap 5.7).
  require_interview boolean not null default false,
  -- The copy in public.jobs (set on first publish, kept afterwards).
  job_id uuid unique,
  published_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (remote or country is not null),
  check (salary_min is null or salary_max is null or salary_max >= salary_min),
  check (
    (salary_min is null and salary_max is null)
    or (salary_currency is not null and salary_period is not null)
  )
);

comment on table public.job_postings is
  'Jobs posted by recruiters; published ones of approved companies are copied into jobs (roadmap 4.2).';

create index job_postings_company on public.job_postings (company_id, updated_at desc);

create trigger job_postings_touch_updated_at
  before update on public.job_postings
  for each row execute function public.touch_updated_at();

alter table public.job_postings enable row level security;

create policy "job_postings: members read their company's postings"
  on public.job_postings for select to authenticated
  using (company_id = (select public.my_company_id()));

revoke all on public.job_postings from anon;
revoke insert, update, delete, truncate on public.job_postings from authenticated;

-- The source for affiliated jobs. It is never fetched: it has no adapter,
-- can't be switched on or asked to run, and the admin console hides it.
alter table public.job_sources drop constraint job_sources_kind_check;
alter table public.job_sources add constraint job_sources_kind_check
  check (kind in ('curated', 'api', 'ats', 'scraper', 'hyperlynx'));
alter table public.job_sources add constraint job_sources_hyperlynx_not_fetched
  check (kind <> 'hyperlynx' or (not enabled and run_requested_at is null));

insert into public.job_sources (id, name, kind, enabled, notes) values
  ('hyperlynx', 'Hyperlynx', 'hyperlynx', false,
   'Jobs posted by approved recruiters on Hyperlynx (4.2). Copied from job_postings; never fetched.')
on conflict (id) do nothing;

-- "AED 8,000-12,000 a month", "From EUR 50,000 a year", or null.
create or replace function public.salary_text(
  p_min numeric, p_max numeric, p_currency text, p_period text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_currency is null or (p_min is null and p_max is null) then null
    else p_currency || ' ' ||
      case
        when p_min is not null and p_max is not null and p_min <> p_max
          then to_char(p_min, 'FM999,999,999') || '–' || to_char(p_max, 'FM999,999,999')
        when p_min is not null and p_max is null then 'from ' || to_char(p_min, 'FM999,999,999')
        when p_min is null then 'up to ' || to_char(p_max, 'FM999,999,999')
        else to_char(p_min, 'FM999,999,999')
      end
      || case p_period when 'month' then ' a month' when 'year' then ' a year' else '' end
  end;
$$;

-- Gives a posting its feed id the first time it is published.
create or replace function public.job_postings_assign_job_id()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'published' then
    new.job_id := coalesce(new.job_id, gen_random_uuid());
    new.published_at := coalesce(new.published_at, now());
    new.closed_at := null;
  elsif new.status = 'closed' and (tg_op = 'INSERT' or old.status <> 'closed') then
    new.closed_at := now();
  end if;
  return new;
end;
$$;

create trigger job_postings_assign_job_id
  before insert or update on public.job_postings
  for each row execute function public.job_postings_assign_job_id();

-- Brings a posting's copy in public.jobs up to date: active while the posting
-- is published and its company approved, expired otherwise. Embeddings are
-- cleared when the text changes, so the next run embeds it again.
create or replace function public.job_posting_sync(p_posting uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.job_postings;
  c public.companies;
begin
  select * into p from public.job_postings where id = p_posting;
  if p.id is null or p.job_id is null then
    return;
  end if;
  select * into c from public.companies where id = p.company_id;

  if p.status = 'published' and c.status = 'approved' then
    insert into public.jobs as j (
      id, source_id, external_id, url, title, company, location, country, city, remote,
      employment_type, seniority, field, description, salary_text, salary_min, salary_max,
      salary_currency, posted_at, deadline, last_seen_at, status, expired_at, is_affiliated,
      dedupe_key
    ) values (
      p.job_id, 'hyperlynx', p.id::text, '/app/opportunities/' || p.job_id, p.title, c.name,
      nullif(p.city, ''), p.country, nullif(p.city, ''), p.remote, p.employment_type,
      p.seniority, p.field, p.description,
      public.salary_text(p.salary_min, p.salary_max, p.salary_currency, p.salary_period),
      p.salary_min, p.salary_max, p.salary_currency, p.published_at, p.deadline, now(),
      'active', null, true, 'hyperlynx-' || p.id
    )
    on conflict (id) do update set
      title = excluded.title, company = excluded.company, location = excluded.location,
      country = excluded.country, city = excluded.city, remote = excluded.remote,
      employment_type = excluded.employment_type, seniority = excluded.seniority,
      field = excluded.field, description = excluded.description,
      salary_text = excluded.salary_text, salary_min = excluded.salary_min,
      salary_max = excluded.salary_max, salary_currency = excluded.salary_currency,
      deadline = excluded.deadline, last_seen_at = now(),
      status = case when excluded.deadline < current_date then 'expired' else 'active' end,
      expired_at = case when excluded.deadline < current_date then now() else null end,
      duplicate_of = null,
      embedding = case
        when j.title is distinct from excluded.title
          or j.description is distinct from excluded.description
          or j.field is distinct from excluded.field
          or j.seniority is distinct from excluded.seniority
        then null else j.embedding end;
  else
    update public.jobs set status = 'expired', expired_at = now()
    where id = p.job_id and status = 'active';
  end if;
end;
$$;

create or replace function public.job_postings_sync_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.job_posting_sync(new.id);
  return null;
end;
$$;

create trigger job_postings_sync
  after insert or update on public.job_postings
  for each row execute function public.job_postings_sync_trigger();

-- A company's approval (or its withdrawal) publishes or hides all its jobs.
create or replace function public.companies_sync_postings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  posting uuid;
begin
  for posting in
    select id from public.job_postings where company_id = new.id and job_id is not null
  loop
    perform public.job_posting_sync(posting);
  end loop;
  return null;
end;
$$;

create trigger companies_sync_postings
  after update of status, name on public.companies
  for each row execute function public.companies_sync_postings();

revoke execute on function public.job_posting_sync(uuid) from public, anon, authenticated;
revoke execute on function public.job_postings_sync_trigger() from public, anon, authenticated;
revoke execute on function public.companies_sync_postings() from public, anon, authenticated;
revoke execute on function public.job_postings_assign_job_id() from public, anon, authenticated;

-- The feed gains "Affiliated only" (p_affiliated). Same rules otherwise.
drop function public.opportunity_feed(text, text, text, text, boolean, boolean, integer, integer);

create function public.opportunity_feed(
  p_view text default 'jobs',
  p_query text default null,
  p_country text default null,
  p_field text default null,
  p_remote boolean default false,
  p_saved boolean default false,
  p_limit integer default 20,
  p_offset integer default 0,
  p_affiliated boolean default false
)
returns table (
  id uuid,
  title text,
  company text,
  location text,
  country text,
  city text,
  remote boolean,
  employment_type text,
  seniority text,
  field text,
  posted_at timestamptz,
  deadline date,
  url text,
  is_affiliated boolean,
  source_id text,
  source_name text,
  source_kind text,
  match_rank integer,
  match_score real,
  match_label text,
  match_reason text,
  match_reranked boolean,
  saved boolean,
  total bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with me as (
    select coalesce(
      (select c.countries from public.candidates c where c.user_id = (select auth.uid())),
      '{}'::text[]
    ) as countries
  ),
  q as (
    -- The search text with LIKE wildcards escaped.
    select nullif(
      replace(replace(replace(btrim(coalesce(p_query, '')), '\', '\\'), '%', '\%'), '_', '\_'),
      ''
    ) as text
  )
  select
    j.id, j.title, j.company, j.location, j.country, j.city, j.remote, j.employment_type,
    j.seniority, j.field, j.posted_at, j.deadline, j.url, j.is_affiliated,
    j.source_id, s.name, s.kind,
    m.rank, m.score, m.label, m.reason, m.reranked,
    coalesce(sv.state = 'saved', false),
    count(*) over ()
  from public.jobs j
  join public.job_sources s on s.id = j.source_id
  left join public.job_matches m on m.job_id = j.id and m.user_id = (select auth.uid())
  left join public.job_saves sv on sv.job_id = j.id and sv.user_id = (select auth.uid())
  cross join me
  cross join q
  where j.status = 'active'
    and j.duplicate_of is null
    and sv.state is distinct from 'hidden'
    and (not p_saved or sv.state = 'saved')
    and (not p_affiliated or j.is_affiliated)
    and case p_view
      when 'internships' then j.employment_type = 'internship'
      when 'scholarships' then j.employment_type in ('scholarship', 'fellowship')
      else j.employment_type is null
        or j.employment_type not in ('internship', 'scholarship', 'fellowship')
    end
    and (q.text is null
      or j.title ilike '%' || q.text || '%'
      or j.company ilike '%' || q.text || '%')
    and (p_country is null or j.country = p_country)
    and (p_field is null or j.field = p_field)
    and (not p_remote or j.remote)
    and (
      m.rank is not null
      or p_view = 'scholarships'
      or q.text is not null
      or p_country is not null
      or p_saved
      or cardinality(me.countries) = 0
      or j.country = any (me.countries)
      or (j.remote and j.country is null)
    )
  order by
    m.rank nulls last,
    j.is_affiliated desc,
    coalesce(j.posted_at, j.first_seen_at) desc,
    j.id
  limit least(greatest(p_limit, 1), 50)
  offset greatest(p_offset, 0);
$$;

revoke execute on function public.opportunity_feed(
  text, text, text, text, boolean, boolean, integer, integer, boolean
) from public, anon;
grant execute on function public.opportunity_feed(
  text, text, text, text, boolean, boolean, integer, integer, boolean
) to authenticated;

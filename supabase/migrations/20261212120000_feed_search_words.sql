-- The feed's search matches every word, in any order, in the title or the
-- company. It matched the whole text as one phrase, so "ICU nurse" missed
-- "Staff Nurse, ICU". Same rules and signature otherwise (grants are kept).
create or replace function public.opportunity_feed(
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
    -- The search's words, with LIKE wildcards escaped; null without a search.
    select case when btrim(coalesce(p_query, '')) <> '' then
      regexp_split_to_array(
        replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_'),
        '\s+'
      )
    end as words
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
    and (q.words is null or not exists (
      select 1 from unnest(q.words) as w (word)
      where j.title not ilike '%' || w.word || '%'
        and coalesce(j.company, '') not ilike '%' || w.word || '%'
    ))
    and (p_country is null or j.country = p_country)
    and (p_field is null or j.field = p_field)
    and (not p_remote or j.remote)
    and (
      m.rank is not null
      or p_view = 'scholarships'
      or q.words is not null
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

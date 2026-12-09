-- Full candidate profiles for recruiters, shortlists and invitations to apply
-- (chunk 6.3, ADR 0014).
--
-- Opening a candidate's full profile is logged, and a recruiter may open 50
-- different profiles in any 24 hours (owner, 2026-12-09): reopening one
-- already counted in that time is free, and candidates who applied to the
-- recruiter's company never count. Shortlists belong to the company, so its
-- recruiters share them. A recruiter can invite a candidate to apply for one
-- of the company's published jobs; the candidate gets a notification and
-- decides. Only the API (service role) uses these tables and functions,
-- after checking the caller's company is approved; the functions check again.

-- Profile views ---------------------------------------------------------------

create table public.candidate_profile_views (
  id bigint generated always as identity primary key,
  recruiter_id uuid not null references auth.users (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  candidate_id uuid not null references auth.users (id) on delete cascade,
  -- The search it was opened from (no foreign key: searches go after 30 days).
  search_id uuid,
  -- Took one of the day's 50 views.
  counted boolean not null,
  -- The candidate had applied to one of the company's jobs (never counted).
  applicant boolean not null,
  created_at timestamptz not null default now()
);

comment on table public.candidate_profile_views is
  'Every opening of a candidate''s full profile by a recruiter (6.3); read through the API only.';

create index candidate_profile_views_recruiter
  on public.candidate_profile_views (recruiter_id, created_at desc);
create index candidate_profile_views_candidate
  on public.candidate_profile_views (candidate_id, created_at desc);

-- Shortlists --------------------------------------------------------------------

create table public.shortlists (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  name text not null check (char_length(name) between 1 and 80 and name = trim(name)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.shortlists is
  'A company''s lists of candidates found in search (6.3), shared by its recruiters.';

create index shortlists_company on public.shortlists (company_id, updated_at desc);

create trigger shortlists_touch_updated_at
  before update on public.shortlists
  for each row execute function public.touch_updated_at();

create table public.shortlist_candidates (
  shortlist_id uuid not null references public.shortlists (id) on delete cascade,
  candidate_id uuid not null references auth.users (id) on delete cascade,
  added_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (shortlist_id, candidate_id)
);

create index shortlist_candidates_candidate on public.shortlist_candidates (candidate_id);

-- Invitations to apply --------------------------------------------------------

create table public.candidate_invites (
  id uuid primary key default gen_random_uuid(),
  posting_id uuid not null references public.job_postings (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  candidate_id uuid not null references auth.users (id) on delete cascade,
  recruiter_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  -- One invitation per candidate and job.
  unique (posting_id, candidate_id)
);

comment on table public.candidate_invites is
  'Recruiters'' invitations to candidates to apply for a job (6.3).';

create index candidate_invites_candidate on public.candidate_invites (candidate_id, created_at desc);
create index candidate_invites_recruiter on public.candidate_invites (recruiter_id, created_at desc);

-- The API alone reads and writes these (service role); nobody else may.
alter table public.candidate_profile_views enable row level security;
alter table public.shortlists enable row level security;
alter table public.shortlist_candidates enable row level security;
alter table public.candidate_invites enable row level security;
revoke all on public.candidate_profile_views, public.shortlists, public.shortlist_candidates,
  public.candidate_invites from anon, authenticated;

-- An invitation is a notification for the candidate.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'application_status', 'new_application', 'company_approved', 'company_rejected',
  'colleague_joined', 'job_invite'
));

-- Helpers -----------------------------------------------------------------------

-- The approved company p_recruiter belongs to, or null.
create function public.recruiter_approved_company(p_recruiter uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.company_id
  from public.company_members m
  join public.companies c on c.id = m.company_id
  where m.user_id = p_recruiter and c.status = 'approved';
$$;

-- Can recruiters find p_candidate (visible, onboarded, listed with a CV)?
create function public.candidate_listed(p_candidate uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.candidate_search cs
    join public.candidates c on c.user_id = cs.user_id
    where cs.user_id = p_candidate and cs.listed
      and c.visible_to_recruiters and c.onboarded_at is not null
  );
$$;

-- Opening a profile -------------------------------------------------------------

-- How many views p_recruiter used in the last 24 hours, and when the oldest
-- of them frees up.
create function public.candidate_profile_quota(p_recruiter uuid)
returns table (used integer, next_free_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer, min(v.created_at) + interval '24 hours'
  from public.candidate_profile_views v
  where v.recruiter_id = p_recruiter and v.counted
    and v.created_at > now() - interval '24 hours';
$$;

-- Logs an opening of p_candidate's full profile by p_recruiter and decides
-- whether it may be shown. No row: the candidate can't be found (not listed,
-- or the recruiter themself). allowed = false: the daily limit is reached.
-- Reloads within 10 minutes of a logged view aren't logged again.
create function public.candidate_profile_open(
  p_recruiter uuid, p_candidate uuid, p_search uuid, p_limit integer
)
returns table (
  allowed boolean, applicant boolean, counted boolean, used integer, next_free_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid := public.recruiter_approved_company(p_recruiter);
  v_applicant boolean;
  v_counted boolean := false;
  v_used integer;
  v_next timestamptz;
begin
  if v_company is null then
    raise exception 'company_not_approved' using errcode = '42501';
  end if;
  if p_candidate = p_recruiter or not public.candidate_listed(p_candidate) then
    return;
  end if;

  v_applicant := exists (
    select 1 from public.applications a
    where a.company_id = v_company and a.candidate_id = p_candidate
  );

  -- One opening at a time per recruiter, so two tabs can't both take the last view.
  perform pg_advisory_xact_lock(hashtextextended('candidate_profile_views:' || p_recruiter, 0));

  select q.used, q.next_free_at into v_used, v_next
  from public.candidate_profile_quota(p_recruiter) q;

  if not v_applicant and not exists (
    select 1 from public.candidate_profile_views v
    where v.recruiter_id = p_recruiter and v.candidate_id = p_candidate and v.counted
      and v.created_at > now() - interval '24 hours'
  ) then
    if v_used >= greatest(p_limit, 0) then
      return query select false, v_applicant, false, v_used, v_next;
      return;
    end if;
    v_counted := true;
  end if;

  if v_counted or not exists (
    select 1 from public.candidate_profile_views v
    where v.recruiter_id = p_recruiter and v.candidate_id = p_candidate
      and v.created_at > now() - interval '10 minutes'
  ) then
    insert into public.candidate_profile_views
      (recruiter_id, company_id, candidate_id, search_id, counted, applicant)
    values (p_recruiter, v_company, p_candidate, p_search, v_counted, v_applicant);
  end if;

  select q.used, q.next_free_at into v_used, v_next
  from public.candidate_profile_quota(p_recruiter) q;
  return query select true, v_applicant, v_counted, v_used, v_next;
end;
$$;

-- Shortlists --------------------------------------------------------------------

-- A shortlist's candidates as recruiters see them in a list: read live (those
-- who stopped being findable are left out) and named by first name and
-- initial, as in search results (owner, 2026-12-09).
create function public.shortlist_page(p_shortlist uuid, p_recruiter uuid)
returns table (
  candidate_id uuid,
  added_at timestamptz,
  short_name text,
  headline text,
  target_roles text[],
  experience_level text,
  years_experience numeric,
  current_location text,
  countries text[],
  skills text[],
  verified boolean,
  score integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select sc.candidate_id, sc.created_at,
    case
      when nullif(trim(p.full_name), '') is null then 'Candidate'
      when position(' ' in trim(p.full_name)) = 0 then trim(p.full_name)
      else split_part(trim(p.full_name), ' ', 1) || ' '
        || upper(left(regexp_replace(trim(p.full_name), '^.*\s', ''), 1)) || '.'
    end,
    cs.headline, c.target_roles, c.experience_level, cs.years_experience,
    c.current_location, c.countries, cs.skills,
    coalesce(v.verified, false), v.score
  from public.shortlists s
  join public.shortlist_candidates sc on sc.shortlist_id = s.id
  join public.candidate_search cs on cs.user_id = sc.candidate_id and cs.listed
  join public.candidates c on c.user_id = sc.candidate_id
    and c.visible_to_recruiters and c.onboarded_at is not null
  left join public.profiles p on p.id = sc.candidate_id
  left join lateral public.search_verification(sc.candidate_id) v on true
  where s.id = p_shortlist
    and s.company_id = public.recruiter_approved_company(p_recruiter)
  order by sc.created_at desc;
$$;

-- Creates a shortlist for p_recruiter's company; raises shortlist_limit when
-- the company already has p_max.
create function public.shortlist_create(p_recruiter uuid, p_name text, p_max integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid := public.recruiter_approved_company(p_recruiter);
  v_id uuid;
begin
  if v_company is null then
    raise exception 'company_not_approved' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('shortlists:' || v_company, 0));
  if (select count(*) from public.shortlists s where s.company_id = v_company) >= greatest(p_max, 0) then
    raise exception 'shortlist_limit' using errcode = 'P0001';
  end if;
  insert into public.shortlists (company_id, created_by, name)
  values (v_company, p_recruiter, trim(p_name))
  returning id into v_id;
  return v_id;
end;
$$;

-- Adds p_candidate to one of the company's shortlists. Returns 'added',
-- 'exists', 'full' (it holds p_max candidates) or 'not_found' (no such list
-- in the company, or the candidate can't be found).
create function public.shortlist_add(
  p_shortlist uuid, p_candidate uuid, p_recruiter uuid, p_max integer
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid := public.recruiter_approved_company(p_recruiter);
begin
  if v_company is null then
    raise exception 'company_not_approved' using errcode = '42501';
  end if;
  -- Locks the list, so two additions can't both take its last place.
  perform 1 from public.shortlists s
  where s.id = p_shortlist and s.company_id = v_company
  for update;
  if not found or p_candidate = p_recruiter or not public.candidate_listed(p_candidate) then
    return 'not_found';
  end if;
  if exists (
    select 1 from public.shortlist_candidates sc
    where sc.shortlist_id = p_shortlist and sc.candidate_id = p_candidate
  ) then
    return 'exists';
  end if;
  if (
    select count(*) from public.shortlist_candidates sc where sc.shortlist_id = p_shortlist
  ) >= greatest(p_max, 0) then
    return 'full';
  end if;
  insert into public.shortlist_candidates (shortlist_id, candidate_id, added_by)
  values (p_shortlist, p_candidate, p_recruiter);
  update public.shortlists set updated_at = now() where id = p_shortlist;
  return 'added';
end;
$$;

-- The company's shortlists with how many findable candidates each holds.
create function public.shortlist_summaries(p_recruiter uuid)
returns table (id uuid, name text, candidates integer, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.name,
    (select count(*)::integer from public.shortlist_candidates sc
     where sc.shortlist_id = s.id and public.candidate_listed(sc.candidate_id)),
    s.updated_at
  from public.shortlists s
  where s.company_id = public.recruiter_approved_company(p_recruiter)
  order by s.updated_at desc
  limit 200;
$$;

-- Invitations -------------------------------------------------------------------

-- Invites p_candidate to apply for p_posting and notifies them. Raises
-- company_not_approved, not_found (the candidate can't be found),
-- job_not_open, already_applied, already_invited or invite_limit
-- (p_limit invitations per recruiter in any 24 hours).
create function public.candidate_invite(
  p_recruiter uuid, p_candidate uuid, p_posting uuid, p_limit integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid := public.recruiter_approved_company(p_recruiter);
  v_title text;
  v_job uuid;
  v_company_name text;
  v_id uuid;
begin
  if v_company is null then
    raise exception 'company_not_approved' using errcode = '42501';
  end if;
  if p_candidate = p_recruiter or not public.candidate_listed(p_candidate) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  select jp.title, jp.job_id, c.name into v_title, v_job, v_company_name
  from public.job_postings jp
  join public.companies c on c.id = jp.company_id
  where jp.id = p_posting and jp.company_id = v_company and jp.status = 'published'
    and jp.job_id is not null and (jp.deadline is null or jp.deadline >= current_date);
  if v_title is null then
    raise exception 'job_not_open' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.applications a
    where a.posting_id = p_posting and a.candidate_id = p_candidate
  ) then
    raise exception 'already_applied' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.candidate_invites i
    where i.posting_id = p_posting and i.candidate_id = p_candidate
  ) then
    raise exception 'already_invited' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('candidate_invites:' || p_recruiter, 0));
  if (
    select count(*) from public.candidate_invites i
    where i.recruiter_id = p_recruiter and i.created_at > now() - interval '24 hours'
  ) >= greatest(p_limit, 0) then
    raise exception 'invite_limit' using errcode = 'P0001';
  end if;

  insert into public.candidate_invites (posting_id, company_id, candidate_id, recruiter_id)
  values (p_posting, v_company, p_candidate, p_recruiter)
  returning id into v_id;

  insert into public.notifications (user_id, kind, title, body, href)
  values (
    p_candidate, 'job_invite',
    left(v_company_name || ' invites you to apply for ' || v_title, 300),
    left('They found your profile in Hyperlynx''s candidate search. Read the job and apply '
      || 'if it interests you.', 500),
    '/app/opportunities/' || v_job
  );
  return v_id;
end;
$$;

revoke execute on function
  public.recruiter_approved_company(uuid),
  public.candidate_listed(uuid),
  public.candidate_profile_quota(uuid),
  public.candidate_profile_open(uuid, uuid, uuid, integer),
  public.shortlist_create(uuid, text, integer),
  public.shortlist_add(uuid, uuid, uuid, integer),
  public.shortlist_page(uuid, uuid),
  public.shortlist_summaries(uuid),
  public.candidate_invite(uuid, uuid, uuid, integer)
from public, anon, authenticated;

grant execute on function
  public.candidate_profile_quota(uuid),
  public.candidate_profile_open(uuid, uuid, uuid, integer),
  public.shortlist_create(uuid, text, integer),
  public.shortlist_add(uuid, uuid, uuid, integer),
  public.shortlist_page(uuid, uuid),
  public.shortlist_summaries(uuid),
  public.candidate_invite(uuid, uuid, uuid, integer)
to service_role;

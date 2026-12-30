-- Job alerts (roadmap 8.2, ADR 0016): every second day, up to 5 jobs from a
-- candidate's best matches that no alert showed them yet. Only apps/api calls
-- these functions and reads the table.

alter table public.emails drop constraint emails_kind_check;
alter table public.emails add constraint emails_kind_check check (kind in (
  'application_status', 'job_invite', 'interview_reviewed',
  'company_approved', 'company_rejected', 'colleague_invite',
  'applicant_digest', 'review_digest', 'job_alert', 'test'
));

-- Which jobs we already emailed someone about: job_matches is rebuilt at every
-- match and an email's content is emptied once it is sent, so neither knows.
create table public.emailed_jobs (
  user_id uuid not null references auth.users (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (user_id, job_id)
);

create index emailed_jobs_job on public.emailed_jobs (job_id);

comment on table public.emailed_jobs is
  'Jobs a candidate was emailed about (8.2), so no alert repeats them. Rows go with the job or the account.';

alter table public.emailed_jobs enable row level security;
revoke all on public.emailed_jobs from anon, authenticated;

-- Noted when the email is really sent: a skipped or failed one hasn't shown
-- anybody anything. The same update empties the content, so read the old row.
create function public.emails_note_jobs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.emailed_jobs (user_id, job_id)
  select new.user_id, j.id
  from jsonb_array_elements(coalesce(old.data -> 'jobs', '[]'::jsonb)) item
  join public.jobs j on j.id::text = item ->> 'id'
  on conflict do nothing;
  return null;
end;
$$;

create trigger emails_note_jobs
  after update of status on public.emails
  for each row
  when (new.status = 'sent' and old.status <> 'sent' and new.kind = 'job_alert'
    and new.user_id is not null)
  execute function public.emails_note_jobs();

-- A candidate's best matches that are worth an email on p_day: open, a strong
-- or good fit, among their 20 best, and new to them (not emailed before, not
-- saved, hidden or applied for).
create function public.jobs_to_email(p_user uuid, p_day date, p_limit integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_agg(
    jsonb_strip_nulls(jsonb_build_object(
      'id', top.id, 'title', top.title, 'company', top.company, 'city', top.city,
      'country', top.country, 'location', top.location, 'remote', top.remote,
      'affiliated', top.is_affiliated, 'label', top.label, 'reason', top.reason
    )) order by top.rank
  )
  from (
    select j.id, j.title, j.company, j.city, j.country, j.location, j.remote, j.is_affiliated,
      m.label, m.reason, m.rank
    from public.job_matches m
    join public.jobs j on j.id = m.job_id
    where m.user_id = p_user and m.rank <= 20 and m.label in ('strong', 'good')
      and j.status = 'active' and j.duplicate_of is null
      and (j.deadline is null or j.deadline >= p_day)
      and not exists (
        select 1 from public.job_saves s where s.user_id = p_user and s.job_id = j.id
      )
      and not exists (
        select 1 from public.emailed_jobs e where e.user_id = p_user and e.job_id = j.id
      )
      and not exists (
        select 1 from public.applications a
        join public.job_postings jp on jp.id = a.posting_id
        where a.candidate_id = p_user and jp.job_id = j.id
      )
    order by m.rank
    limit p_limit
  ) top;
$$;

-- Queues today's alerts. Everyone gets theirs every second day; half of the
-- candidates on even days and half on odd ones, so the daily limit goes twice
-- as far. Safe to call again: one email per person and day. Nothing new, no
-- email. Returns how many were added.
create function public.emails_queue_job_alerts(p_day date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_added integer;
begin
  insert into public.emails (user_id, kind, dedupe_key, priority, data)
  select c.user_id, 'job_alert', 'job_alert:' || c.user_id || ':' || p_day, 2,
    jsonb_build_object('jobs', picked.jobs)
  from public.candidates c
  join auth.users u on u.id = c.user_id and u.email_confirmed_at is not null
  cross join lateral (select public.jobs_to_email(c.user_id, p_day, 5) as jobs) picked
  where c.job_alerts and c.onboarded_at is not null
    and ((p_day - date '2026-01-01') & 1) = (hashtext(c.user_id::text) & 1)
    and picked.jobs is not null
  on conflict (dedupe_key) do nothing;
  get diagnostics v_added = row_count;
  return v_added;
end;
$$;

-- As in 8.1, plus: `turned_off` also names the opt-in emails (job alerts, the
-- newsletter) a candidate no longer wants, so turning them off stops an email
-- that is already waiting.
create or replace function public.emails_claim(p_limit integer, p_daily_limit integer)
returns table (
  id uuid, kind text, data jsonb, attempts smallint, user_id uuid,
  email text, confirmed boolean, full_name text, turned_off text[]
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_room integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('emails_claim', 0));

  -- An invite's link exists only while it is being sent (the database keeps
  -- its hash), so it can't be sent again.
  update public.emails e
  set status = case when e.kind in ('colleague_invite', 'test') then 'failed' else 'queued' end,
      reason = 'interrupted'
  where e.status = 'sending' and e.claimed_at < now() - interval '15 minutes';

  update public.emails e
  set status = 'skipped', reason = 'too_old', data = '{}'::jsonb
  where e.status = 'queued' and e.created_at < now() - interval '3 days';

  v_room := least(greatest(p_limit, 0), p_daily_limit - public.emails_used_today());
  if v_room <= 0 then
    return;
  end if;

  return query
  with taken as (
    select e.id from public.emails e
    where e.status = 'queued' and e.send_after <= now()
    order by e.priority, e.created_at
    limit v_room
    for update skip locked
  ), claimed as (
    update public.emails e
    set status = 'sending', claimed_at = now(), attempts = e.attempts + 1, reason = null
    from taken where e.id = taken.id
    returning e.id, e.kind, e.data, e.attempts, e.user_id, e.priority, e.created_at
  )
  select c.id, c.kind, c.data, c.attempts, c.user_id,
    u.email::text, u.email_confirmed_at is not null, p.full_name,
    array(
      select ep.category from public.email_preferences ep
      where ep.user_id = c.user_id and not ep.enabled
      union all
      select 'job_alerts' from public.candidates cd
      where cd.user_id = c.user_id and not cd.job_alerts
      union all
      select 'newsletter' from public.candidates cd
      where cd.user_id = c.user_id and not cd.newsletter
    )
  from claimed c
  left join auth.users u on u.id = c.user_id
  left join public.profiles p on p.id = c.user_id
  order by c.priority, c.created_at;
end;
$$;

revoke execute on function
  public.emails_note_jobs(),
  public.jobs_to_email(uuid, date, integer),
  public.emails_queue_job_alerts(date)
from public, anon, authenticated;

grant execute on function public.emails_queue_job_alerts(date) to service_role;

-- The weekly newsletter (roadmap 8.3, ADR 0016). A job in GitHub Actions
-- (services/ai, lynx_ai.newsletter) writes each candidate's issue overnight
-- and adds it to the email queue; apps/api sends it on Tuesday morning. Only
-- these two read and write the tables.

alter table public.emails drop constraint emails_kind_check;
alter table public.emails add constraint emails_kind_check check (kind in (
  'application_status', 'job_invite', 'interview_reviewed',
  'company_approved', 'company_rejected', 'colleague_invite',
  'applicant_digest', 'review_digest', 'job_alert', 'newsletter', 'test'
));

-- The owner's words for one issue; no row, no note.
create table public.newsletter_notes (
  issue_date date primary key check (extract(isodow from issue_date) = 2),
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

comment on table public.newsletter_notes is
  'The team''s note in a Tuesday''s newsletter (8.3), written on the admin page and read when the issue is sent.';

-- Which tip each issue gave, so the next one gives another: the email's
-- content is emptied once it is sent. Deleted after 180 days, like the log.
create table public.newsletter_tips (
  user_id uuid not null references auth.users (id) on delete cascade,
  issue_date date not null,
  about text not null check (about in ('cv', 'interview')),
  title text not null check (char_length(title) between 1 and 120),
  created_at timestamptz not null default now(),
  primary key (user_id, issue_date)
);

comment on table public.newsletter_tips is
  'The tip in each newsletter a candidate was written (8.3), so tips don''t repeat. Kept for 180 days.';

alter table public.newsletter_notes enable row level security;
alter table public.newsletter_tips enable row level security;
revoke all on public.newsletter_notes, public.newsletter_tips from anon, authenticated;

-- Jobs in a newsletter count as shown too, so no alert repeats them.
drop trigger emails_note_jobs on public.emails;
create trigger emails_note_jobs
  after update of status on public.emails
  for each row
  when (new.status = 'sent' and old.status <> 'sent' and new.user_id is not null
    and new.kind in ('job_alert', 'newsletter'))
  execute function public.emails_note_jobs();

-- As in 8.2, plus: on a Tuesday the newsletter brings the new jobs, so whoever
-- gets one gets no alert that day.
create or replace function public.emails_queue_job_alerts(p_day date)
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
    and not exists (
      select 1 from public.emails e
      where e.dedupe_key = 'newsletter:' || c.user_id || ':' || p_day
    )
  on conflict (dedupe_key) do nothing;
  get diagnostics v_added = row_count;
  return v_added;
end;
$$;

-- Who still needs an issue: candidates who asked for the newsletter, with a
-- confirmed address that isn't reserved for tests (the API sends those
-- nothing). p_tests includes them, to try the writer out.
create function public.newsletter_due(p_issue date, p_limit integer, p_tests boolean default false)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.user_id
  from public.candidates c
  join auth.users u on u.id = c.user_id and u.email_confirmed_at is not null
  where c.newsletter and c.onboarded_at is not null
    and (p_tests or u.email !~* '[@.](test|example|invalid|localhost)$|[@.]example\.(com|net|org)$')
    and not exists (
      select 1 from public.emails e
      where e.dedupe_key = 'newsletter:' || c.user_id || ':' || p_issue
    )
  order by c.user_id
  limit p_limit;
$$;

-- Queues one issue for Tuesday 09:00 in India and remembers its tip. False
-- when the person already has one for that day, or turned the newsletter off.
create function public.newsletter_add(p_user uuid, p_issue date, p_data jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if extract(isodow from p_issue) <> 2 then
    raise exception 'newsletter_not_a_tuesday' using errcode = '22023';
  end if;
  if not exists (select 1 from public.candidates c where c.user_id = p_user and c.newsletter) then
    return false;
  end if;
  insert into public.emails (user_id, kind, dedupe_key, priority, data, send_after)
  values (p_user, 'newsletter', 'newsletter:' || p_user || ':' || p_issue, 3,
    p_data || jsonb_build_object('issue', p_issue),
    (p_issue + time '09:00') at time zone 'Asia/Kolkata')
  on conflict (dedupe_key) do nothing;
  if not found then
    return false;
  end if;
  insert into public.newsletter_tips (user_id, issue_date, about, title)
  values (p_user, p_issue, p_data #>> '{tip,about}', left(p_data #>> '{tip,title}', 120))
  on conflict (user_id, issue_date) do nothing;
  return true;
end;
$$;

revoke execute on function
  public.newsletter_due(date, integer, boolean),
  public.newsletter_add(uuid, date, jsonb)
from public, anon, authenticated;

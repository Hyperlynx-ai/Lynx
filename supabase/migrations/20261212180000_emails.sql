-- Emails (roadmap 8.1, ADR 0016): a queue that is also the send log, filled
-- by the in-app notifications, and each person's choices about event emails.
-- Only apps/api reads and writes these tables.

-- Choices -------------------------------------------------------------------------

-- Event emails are on until the person turns them off (owner, 2026-12-12):
-- no row means on. Job alerts and the newsletter are opt-in and stay in
-- public.candidates.
create table public.email_preferences (
  user_id uuid not null references auth.users (id) on delete cascade,
  category text not null check (category in (
    'application_updates', 'job_invites', 'applicant_digest', 'review_digest'
  )),
  enabled boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, category)
);

comment on table public.email_preferences is
  'Event emails a person turned off or back on (8.1); no row means on. Every change is also in consents.';

alter table public.consents drop constraint consents_kind_check;
alter table public.consents add constraint consents_kind_check check (kind in (
  'recruiter_visibility', 'recruiter_contact', 'job_alerts', 'newsletter',
  'interview',
  'interview_recording', 'interview_proctoring',
  'interview_share_results', 'interview_share_recording',
  -- Event emails (8.1).
  'application_updates', 'job_invites', 'applicant_digest', 'review_digest'
));

-- The queue and log ---------------------------------------------------------------

create table public.emails (
  id uuid primary key default gen_random_uuid(),
  -- Null when the person has no account yet (a colleague's invite).
  user_id uuid references auth.users (id) on delete cascade,
  kind text not null check (kind in (
    'application_status', 'job_invite', 'interview_reviewed',
    'company_approved', 'company_rejected', 'colleague_invite',
    'applicant_digest', 'review_digest', 'test'
  )),
  -- One email per event: "notification:<id>", "applicant_digest:<user>:<day>".
  dedupe_key text not null unique check (char_length(dedupe_key) between 1 and 200),
  -- 0 events, 1 summaries, 2 job alerts, 3 newsletter: who goes first when
  -- the daily limit is close.
  priority smallint not null default 0 check (priority between 0 and 9),
  -- What the template needs. Emptied once the email is sent or given up.
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  status text not null default 'queued' check (status in (
    'queued', 'sending', 'sent', 'skipped', 'failed'
  )),
  -- Why it was skipped, failed or put back: a short code, never an address.
  reason text check (reason ~ '^[a-z0-9_]{1,80}$'),
  attempts smallint not null default 0,
  send_after timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  -- Resend's id, to find the email in their dashboard.
  provider_id text check (char_length(provider_id) <= 100),
  created_at timestamptz not null default now()
);

comment on table public.emails is
  'Email queue and send log (8.1). Never holds an address: it is read from the account when sending. Rows are deleted after 180 days.';

create index emails_queue on public.emails (priority, created_at) where status = 'queued';
create index emails_sent on public.emails (sent_at) where status = 'sent';
create index emails_created on public.emails (created_at desc);
create index emails_user on public.emails (user_id, created_at desc);

-- Server only: row-level security on with no policies, and no grants.
alter table public.email_preferences enable row level security;
alter table public.emails enable row level security;
revoke all on public.email_preferences, public.emails from anon, authenticated;

-- Events -------------------------------------------------------------------------

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'application_status', 'new_application', 'company_approved', 'company_rejected',
  'colleague_joined', 'job_invite', 'interview_reviewed'
));

-- The bell and the inbox say the same thing: these notifications are also
-- emailed. New applicants are not (they come once a day, without names).
create function public.notifications_queue_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.emails (user_id, kind, dedupe_key, data)
  values (
    new.user_id, new.kind, 'notification:' || new.id,
    jsonb_strip_nulls(jsonb_build_object('title', new.title, 'body', new.body, 'href', new.href))
  )
  on conflict (dedupe_key) do nothing;
  return null;
end;
$$;

create trigger notifications_queue_email
  after insert on public.notifications
  for each row
  when (new.kind in (
    'application_status', 'job_invite', 'interview_reviewed', 'company_approved', 'company_rejected'
  ))
  execute function public.notifications_queue_email();

-- The Hyperlynx team decided on an interview's flags (5.6): the candidate
-- hears about it (KL-54). The note stays on the interview's page.
create function public.interviews_notify_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, kind, title, body, href)
  values (
    new.candidate_id, 'interview_reviewed',
    case new.integrity_review
      when 'cleared' then 'Your interview is reviewed: the result stands'
      else 'Your interview is reviewed: the result isn''t shared'
    end,
    case new.integrity_review
      when 'cleared' then 'Our team looked at the moments the camera check flagged and cleared them.'
      else 'Our team looked at the moments the camera check flagged. Their note is on the interview''s page.'
    end,
    '/app/interviews/' || new.id
  );
  return null;
end;
$$;

create trigger interviews_notify_review
  after update of integrity_review on public.interviews
  for each row
  when (new.integrity_review is not null and new.integrity_review is distinct from old.integrity_review)
  execute function public.interviews_notify_review();

-- Once a day, for the 24 hours up to 09:00 India time on p_day: how many new
-- applicants each job has, for every recruiter of the company; and what waits
-- for a review, for every admin. Safe to call again: one email per person and
-- day. Returns how many were added.
create function public.emails_queue_digests(p_day date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_until timestamptz := (p_day + time '09:00') at time zone 'Asia/Kolkata';
  v_recruiters integer;
  v_admins integer := 0;
  v_companies integer;
  v_interviews integer;
begin
  insert into public.emails (user_id, kind, dedupe_key, priority, data)
  select m.user_id, 'applicant_digest', 'applicant_digest:' || m.user_id || ':' || p_day, 1,
    jsonb_build_object('jobs', jobs.list)
  from (
    select per_job.company_id,
      jsonb_agg(
        jsonb_build_object('id', per_job.posting_id, 'title', per_job.title, 'count', per_job.n)
        order by per_job.n desc, per_job.title
      ) as list
    from (
      select a.company_id, a.posting_id, jp.title, count(*) as n
      from public.applications a
      join public.job_postings jp on jp.id = a.posting_id
      join public.companies c on c.id = a.company_id and c.status = 'approved'
      -- Still to be looked at: what they already sorted isn't news.
      where a.stage = 'new' and a.withdrawn_at is null
        and a.created_at >= v_until - interval '24 hours' and a.created_at < v_until
      group by a.company_id, a.posting_id, jp.title
    ) per_job
    group by per_job.company_id
  ) jobs
  join public.company_members m on m.company_id = jobs.company_id
  on conflict (dedupe_key) do nothing;
  get diagnostics v_recruiters = row_count;

  select count(*) into v_companies from public.companies where status = 'pending';
  select count(*) into v_interviews from public.interviews
  where status = 'completed' and integrity = 'needs_review' and integrity_review is null;
  if v_companies + v_interviews > 0 then
    insert into public.emails (user_id, kind, dedupe_key, priority, data)
    select p.id, 'review_digest', 'review_digest:' || p.id || ':' || p_day, 1,
      jsonb_build_object('companies', v_companies, 'interviews', v_interviews)
    from public.profiles p where p.role = 'admin'
    on conflict (dedupe_key) do nothing;
    get diagnostics v_admins = row_count;
  end if;
  return v_recruiters + v_admins;
end;
$$;

-- Sending -----------------------------------------------------------------------

-- Emails that count towards today's limit (Resend counts UTC days).
create function public.emails_used_today()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.emails
  where status = 'sending'
    or (status = 'sent'
      and sent_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc');
$$;

-- Takes up to p_limit queued emails for sending, within p_daily_limit, with
-- what is needed to address them: the account's email (and whether it is
-- confirmed), the name and which kinds of email the person turned off. An
-- email whose sender stopped half-way is taken again; one that waited more
-- than 3 days is old news and is skipped.
create function public.emails_claim(p_limit integer, p_daily_limit integer)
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
    )
  from claimed c
  left join auth.users u on u.id = c.user_id
  left join public.profiles p on p.id = c.user_id
  order by c.priority, c.created_at;
end;
$$;

-- Logs an email that is sent at once, not queued (a colleague's invite, an
-- admin's test). Returns its id, or null when today's limit is used up.
create function public.emails_start(
  p_kind text, p_user uuid, p_dedupe_key text, p_data jsonb, p_daily_limit integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('emails_claim', 0));
  if public.emails_used_today() >= p_daily_limit then
    return null;
  end if;
  insert into public.emails (user_id, kind, dedupe_key, data, status, claimed_at, attempts)
  values (p_user, p_kind, p_dedupe_key, p_data, 'sending', now(), 1)
  returning id into v_id;
  return v_id;
end;
$$;

-- Turns a kind of email on or off and logs the change in consents (PRIV-03).
-- Returns whether anything changed. Job alerts and the newsletter are only
-- for candidates with a profile.
create function public.email_preference_set(
  p_user uuid, p_category text, p_enabled boolean, p_text_version text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('email_preference:' || p_user, 0));
  if p_category in ('job_alerts', 'newsletter') then
    select case p_category when 'job_alerts' then c.job_alerts else c.newsletter end
    into v_before
    from public.candidates c where c.user_id = p_user;
    if v_before is null or v_before = p_enabled then
      return false;
    end if;
    update public.candidates c
    set job_alerts = case when p_category = 'job_alerts' then p_enabled else c.job_alerts end,
        newsletter = case when p_category = 'newsletter' then p_enabled else c.newsletter end
    where c.user_id = p_user;
  else
    select ep.enabled into v_before from public.email_preferences ep
    where ep.user_id = p_user and ep.category = p_category;
    if coalesce(v_before, true) = p_enabled then
      return false;
    end if;
    insert into public.email_preferences (user_id, category, enabled)
    values (p_user, p_category, p_enabled)
    on conflict (user_id, category) do update set enabled = excluded.enabled, updated_at = now();
  end if;
  insert into public.consents (user_id, kind, granted, text_version)
  values (p_user, p_category, p_enabled, p_text_version);
  return true;
end;
$$;

revoke execute on function
  public.notifications_queue_email(),
  public.interviews_notify_review(),
  public.emails_queue_digests(date),
  public.emails_used_today(),
  public.emails_claim(integer, integer),
  public.emails_start(text, uuid, text, jsonb, integer),
  public.email_preference_set(uuid, text, boolean, text)
from public, anon, authenticated;

grant execute on function
  public.emails_queue_digests(date),
  public.emails_used_today(),
  public.emails_claim(integer, integer),
  public.emails_start(text, uuid, text, jsonb, integer),
  public.email_preference_set(uuid, text, boolean, text)
to service_role;

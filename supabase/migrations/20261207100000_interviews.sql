-- AI interviews (roadmap 5.1, ADR 0013): one row per interview. apps/api
-- creates it (after the limits below), dispatches the LiveKit agent with a
-- per-interview key, and the agent reports back with that key. Candidates
-- read their own interviews; nobody writes through the Data API.

create table public.interviews (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references auth.users (id) on delete cascade,
  -- practice: unlimited within a daily cap; verification: once every 30 days;
  -- job: for one affiliated job (roadmap 5.7).
  kind text not null check (kind in ('practice', 'verification', 'job')),
  track text not null check (track in ('behavioral', 'technical', 'global_fit', 'career_coach')),
  posting_id uuid references public.job_postings (id) on delete set null,
  status text not null default 'created' check (status in
    ('created', 'live', 'completed', 'no_show', 'failed', 'abandoned')),
  room_name text not null unique check (char_length(room_name) between 1 and 100),
  -- SHA-256 (hex) of the key the agent uses to report back; the key itself is
  -- never stored.
  agent_key_hash text not null check (agent_key_hash ~ '^[0-9a-f]{64}$'),
  -- What the candidate agreed to share with recruiters (owner decision
  -- 2026-12-03: verification results on by default, practice never shared,
  -- recordings off by default).
  share_results boolean not null default false,
  share_recording boolean not null default false,
  -- Which model ran the interview (no personal data).
  model text check (char_length(model) <= 120),
  started_at timestamptz,
  ended_at timestamptz,
  duration_s integer check (duration_s >= 0),
  end_reason text check (char_length(end_reason) <= 60),
  -- [{"role": "interviewer" | "candidate", "text": ..., "at": seconds from start}]
  transcript jsonb not null default '[]'::jsonb check (
    jsonb_typeof(transcript) = 'array' and pg_column_size(transcript) <= 524288
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind <> 'practice' or not share_results),
  check (kind <> 'practice' or not share_recording)
);

comment on table public.interviews is
  'Lynx''s voice and video interviews (roadmap Phase 5). Written by apps/api only.';

create index interviews_candidate on public.interviews (candidate_id, created_at desc);

create trigger interviews_touch_updated_at
  before update on public.interviews
  for each row execute function public.touch_updated_at();

alter table public.interviews enable row level security;

create policy "interviews: candidates read their own"
  on public.interviews for select to authenticated
  using (candidate_id = (select auth.uid()));

-- Everything except the agent key's hash.
revoke all on public.interviews from anon, authenticated;
grant select (
  id, candidate_id, kind, track, posting_id, status, room_name, share_results, share_recording,
  model, started_at, ended_at, duration_s, end_reason, transcript, created_at, updated_at
) on public.interviews to authenticated;

-- Consent kinds for interviews (policy PRIV-03).
alter table public.consents drop constraint consents_kind_check;
alter table public.consents add constraint consents_kind_check check (kind in (
  'recruiter_visibility', 'recruiter_contact', 'job_alerts', 'newsletter',
  -- Lynx hears and sees the candidate during an interview.
  'interview',
  'interview_recording', 'interview_proctoring',
  'interview_share_results', 'interview_share_recording'
));

-- Limits (owner decision 2026-12-03).
create or replace function public.interview_practice_daily_limit() returns integer
language sql immutable set search_path = '' as $$ select 3 $$;
create or replace function public.interview_verification_wait_days() returns integer
language sql immutable set search_path = '' as $$ select 30 $$;

-- Creates an interview for p_user after the limits: one interview at a time;
-- at most 3 practice interviews a day; a verification interview once every 30
-- days (counting only ones that started). An interview created more than 20
-- minutes ago that never started is marked abandoned first. Raises
-- 'not_a_candidate', 'interview_in_progress', 'practice_limit',
-- 'verification_wait' or 'not_available' (job interviews arrive in 5.7).
-- Called by apps/api only.
create or replace function public.interview_create(
  p_user uuid,
  p_kind text,
  p_track text,
  p_room text,
  p_key_hash text,
  p_share_results boolean,
  p_share_recording boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  if (select role from public.profiles where id = p_user) is distinct from 'candidate' then
    raise exception 'not_a_candidate';
  end if;
  if p_kind = 'job' then
    raise exception 'not_available';
  end if;
  -- Serialises starts per candidate, so two tabs can't both pass the checks.
  perform pg_advisory_xact_lock(hashtextextended('interview_create:' || p_user::text, 0));

  update public.interviews set status = 'abandoned', end_reason = 'never_started'
  where candidate_id = p_user and status = 'created' and created_at < now() - interval '20 minutes';
  update public.interviews set status = 'abandoned', end_reason = 'no_report'
  where candidate_id = p_user and status = 'live' and started_at < now() - interval '1 hour';

  -- One at a time (also keeps two tabs from starting two interviews).
  if exists (
    select 1 from public.interviews
    where candidate_id = p_user and status in ('created', 'live')
  ) then
    raise exception 'interview_in_progress';
  end if;

  if p_kind = 'practice' and (
    select count(*) from public.interviews
    where candidate_id = p_user and kind = 'practice'
      and status not in ('failed', 'no_show')
      and created_at > now() - interval '1 day'
  ) >= public.interview_practice_daily_limit() then
    raise exception 'practice_limit';
  end if;

  if p_kind = 'verification' and exists (
    select 1 from public.interviews
    where candidate_id = p_user and kind = 'verification'
      and started_at is not null
      and started_at > now() - make_interval(days => public.interview_verification_wait_days())
  ) then
    raise exception 'verification_wait';
  end if;

  insert into public.interviews
    (candidate_id, kind, track, room_name, agent_key_hash, share_results, share_recording)
  values (
    p_user, p_kind, p_track, p_room, p_key_hash,
    p_kind <> 'practice' and p_share_results,
    p_kind <> 'practice' and p_share_recording
  )
  returning id into new_id;
  return new_id;
end;
$$;

revoke execute on function public.interview_create(uuid, text, text, text, text, boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.interview_create(uuid, text, text, text, text, boolean, boolean)
  to service_role;

-- Job interviews (roadmap 5.7, ADR 0013; owner decisions 2026-12-09). An
-- interview can be about one job in the feed: a private practice interview
-- for any job, or the interview an affiliated job asks for before applying
-- (kind 'job': one try per job, recorded and proctored, its scores and
-- integrity summary sent with the application). The questions come from the
-- job description and the candidate's CV; the scorecard has five job skills.

-- The job an interview is about. The title and company are kept so the
-- interview still says what it was for when the job leaves the feed.
alter table public.interviews
  add column job_id uuid references public.jobs (id) on delete set null,
  add column job_title text check (char_length(job_title) <= 300),
  add column job_company text check (char_length(job_company) <= 200);

alter table public.interviews drop constraint interviews_track_check;
alter table public.interviews
  add constraint interviews_track_check
    check (track in ('behavioral', 'technical', 'global_fit', 'career_coach', 'job')),
  add constraint interviews_job_track check (kind <> 'job' or track = 'job'),
  add constraint interviews_verification_not_job check (kind <> 'verification' or track <> 'job');

comment on column public.interviews.job_id is
  'The job in the feed this interview is about (track ''job'', 5.7); kind ''job'' also sets posting_id.';

-- Finding a candidate's interview for an affiliated job.
create index interviews_job_posting on public.interviews (posting_id, candidate_id)
  where kind = 'job';

grant select (job_id, job_title, job_company) on public.interviews to authenticated;

-- The job interview sent with an application.
alter table public.applications
  add column interview_id uuid references public.interviews (id) on delete set null;

comment on column public.applications.interview_id is
  'The job interview the job asked for (5.7): its scores and integrity summary go to the company.';

-- interview_create gains the job. Raises 'not_a_candidate', 'not_available',
-- 'job_not_found', 'interview_in_progress', 'practice_limit',
-- 'verification_wait', 'already_applied' or 'job_interview_taken'.
drop function public.interview_create(uuid, text, text, text, text, boolean, boolean);

create function public.interview_create(
  p_user uuid,
  p_kind text,
  p_track text,
  p_room text,
  p_key_hash text,
  p_share_results boolean,
  p_share_recording boolean,
  p_job uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
  job_found boolean := false;
  v_title text;
  v_company text;
  posting public.job_postings;
begin
  if (select role from public.profiles where id = p_user) is distinct from 'candidate' then
    raise exception 'not_a_candidate';
  end if;
  -- The job track needs a job, and only it has one; verification isn't about a job.
  if (p_track = 'job') is distinct from (p_job is not null)
    or (p_kind = 'job' and p_track <> 'job')
    or (p_kind = 'verification' and p_track = 'job')
  then
    raise exception 'not_available';
  end if;
  if p_job is not null then
    select true, j.title, j.company into job_found, v_title, v_company
    from public.jobs j where j.id = p_job;
    if not coalesce(job_found, false) then
      raise exception 'job_not_found';
    end if;
  end if;
  -- The interview an affiliated job asks for: only while the job is open.
  if p_kind = 'job' then
    select * into posting from public.job_postings where job_id = p_job;
    if posting.id is null
      or not posting.require_interview
      or posting.status <> 'published'
      or (posting.deadline is not null and posting.deadline < current_date)
      or not exists (
        select 1 from public.companies c where c.id = posting.company_id and c.status = 'approved'
      )
    then
      raise exception 'not_available';
    end if;
    v_company := coalesce(
      (select c.name from public.companies c where c.id = posting.company_id), v_company
    );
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

  -- Practice for a job counts like any practice interview.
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

  -- One try per job (owner, 2026-12-09): one that started counts, unless it
  -- failed on our side.
  if p_kind = 'job' then
    if exists (
      select 1 from public.applications where posting_id = posting.id and candidate_id = p_user
    ) then
      raise exception 'already_applied';
    end if;
    if exists (
      select 1 from public.interviews
      where candidate_id = p_user and kind = 'job' and posting_id = posting.id
        and started_at is not null and status <> 'failed'
    ) then
      raise exception 'job_interview_taken';
    end if;
  end if;

  insert into public.interviews (
    candidate_id, kind, track, posting_id, job_id, job_title, job_company,
    room_name, agent_key_hash, share_results, share_recording
  )
  values (
    p_user, p_kind, p_track, posting.id, p_job, left(v_title, 300), left(v_company, 200),
    p_room, p_key_hash,
    -- A job interview's results go with the application, not to every recruiter.
    p_kind = 'verification' and p_share_results,
    p_kind = 'verification' and p_share_results and p_share_recording
  )
  returning id into new_id;
  return new_id;
end;
$$;

revoke execute on function public.interview_create(uuid, text, text, text, text, boolean, boolean, uuid)
  from public, anon, authenticated;
grant execute on function public.interview_create(uuid, text, text, text, text, boolean, boolean, uuid)
  to service_role;

-- Applying to a job that asks for a Lynx interview needs one that was taken
-- (started and ended, not failed on our side); it goes with the application.
-- Adds 'interview_required' to application_create's refusals.
create or replace function public.application_create(
  p_user uuid,
  p_posting uuid,
  p_cv_version uuid,
  p_answers text[],
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.job_postings;
  questions jsonb;
  taken uuid;
  new_id uuid;
begin
  if (select role from public.profiles where id = p_user) is distinct from 'candidate' then
    raise exception 'not_a_candidate';
  end if;
  select * into p from public.job_postings where id = p_posting;
  if p.id is null
    or p.status <> 'published'
    or (p.deadline is not null and p.deadline < current_date)
    or not exists (
      select 1 from public.companies c where c.id = p.company_id and c.status = 'approved'
    )
  then
    raise exception 'job_not_open';
  end if;
  if not exists (select 1 from public.cv_versions v where v.id = p_cv_version and v.user_id = p_user) then
    raise exception 'cv_not_yours';
  end if;
  questions := p.screening_questions;
  if coalesce(cardinality(p_answers), 0) <> jsonb_array_length(questions)
    or exists (select 1 from unnest(coalesce(p_answers, '{}')) a where char_length(btrim(a)) not between 2 and 1000)
  then
    raise exception 'answers_mismatch';
  end if;
  if exists (select 1 from public.applications where posting_id = p.id and candidate_id = p_user) then
    raise exception 'already_applied';
  end if;
  if p.require_interview then
    select i.id into taken from public.interviews i
    where i.candidate_id = p_user and i.kind = 'job' and i.posting_id = p.id
      and i.started_at is not null and i.status in ('completed', 'abandoned')
    order by i.created_at desc
    limit 1;
    if taken is null then
      raise exception 'interview_required';
    end if;
  end if;

  insert into public.applications (posting_id, company_id, candidate_id, cv_version_id, note, answers, interview_id)
  values (
    p.id, p.company_id, p_user, p_cv_version, nullif(btrim(p_note), ''),
    coalesce((
      select jsonb_agg(jsonb_build_object('question', q.value #>> '{}', 'answer', btrim(a.answer)) order by q.ordinality)
      from jsonb_array_elements(questions) with ordinality q
      join unnest(p_answers) with ordinality a (answer, ordinality) using (ordinality)
    ), '[]'::jsonb),
    taken
  )
  returning id into new_id;
  insert into public.application_events (application_id, actor_id, kind, stage)
  values (new_id, p_user, 'applied', 'new');
  return new_id;
end;
$$;

revoke execute on function public.application_create(uuid, uuid, uuid, text[], text)
  from public, anon, authenticated;
grant execute on function public.application_create(uuid, uuid, uuid, text[], text) to service_role;

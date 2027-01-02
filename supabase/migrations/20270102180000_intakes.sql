-- The intake form of the Core Program and its 14-day clock (chunk 9.3, ADR
-- 0017).
--
-- A customer who has joined fills in one form, saved as they go. Once it is
-- sent, the 14 days run; they stand still while we wait for the customer: an
-- unanswered question, or a form the team gave back. The clock is kept here by
-- triggers, so no code can forget to stop or start it.
--
-- Like the other customer tables, only the API (service role) reads and writes
-- these: they hold a passport name, a nationality and salaries.

create table public.intakes (
  enrolment_id uuid primary key references public.enrolments (id) on delete cascade,
  -- Deleting the account deletes the form with it.
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'submitted')),
  -- IntakeAnswers (packages/shared/src/intake.ts).
  answers jsonb not null
    check (jsonb_typeof(answers) = 'object' and pg_column_size(answers) <= 524288),
  -- The PDF of their LinkedIn profile, in their own folder of the cvs bucket,
  -- and what Lynx read in it (CvData).
  linkedin_path text check (linkedin_path like user_id::text || '/%'),
  linkedin_name text check (char_length(linkedin_name) between 1 and 255),
  linkedin_data jsonb check (jsonb_typeof(linkedin_data) = 'object'),
  -- The documents the form was filled in from: the CV version and the PDF.
  read_from text check (char_length(read_from) <= 400),
  -- The CV as it was when the form was sent: later edits don't change our work.
  cv_version_id uuid references public.cv_versions (id) on delete set null,
  cv_data jsonb check (jsonb_typeof(cv_data) = 'object'),
  -- The customer agreed to the processing; without that there is no form.
  consented_at timestamptz not null default now(),
  may_contact boolean not null default false,
  submitted_at timestamptz,
  started_at timestamptz,
  due_at timestamptz,
  paused_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint intakes_linkedin check ((linkedin_path is null) = (linkedin_name is null)),
  constraint intakes_sent check (
    status = 'draft' or (submitted_at is not null and cv_data is not null
      and linkedin_path is not null and started_at is not null)
  ),
  constraint intakes_clock check (
    (started_at is null) = (due_at is null) and (paused_at is null or started_at is not null)
  )
);

comment on table public.intakes is
  'A Core customer''s intake form, and the clock that runs once it is sent.';

create index intakes_user on public.intakes (user_id);
create index intakes_due on public.intakes (due_at) where status = 'submitted';

create trigger intakes_touch_updated_at
  before update on public.intakes
  for each row execute function public.touch_updated_at();

create table public.intake_questions (
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null references public.intakes (enrolment_id) on delete cascade,
  question text not null check (char_length(trim(question)) between 3 and 1000),
  asked_by uuid references auth.users (id) on delete set null,
  asked_at timestamptz not null default now(),
  answer text check (char_length(trim(answer)) between 1 and 3000),
  answered_at timestamptz,
  constraint intake_questions_answered check ((answer is null) = (answered_at is null))
);

comment on table public.intake_questions is
  'What the team asked a customer after the form was sent. An open one stops the clock.';

create index intake_questions_enrolment on public.intake_questions (enrolment_id, asked_at);

-- Stops the clock when we start to wait for the customer, and moves the
-- delivery date by the time we waited when we no longer do.
create function public.intake_clock(p_enrolment uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.intakes;
  v_waiting boolean;
begin
  select * into v_row from public.intakes where enrolment_id = p_enrolment for update;
  if not found or v_row.started_at is null then
    return;
  end if;
  v_waiting := v_row.status = 'draft' or exists (
    select 1 from public.intake_questions
    where enrolment_id = p_enrolment and answered_at is null);
  if v_waiting and v_row.paused_at is null then
    update public.intakes set paused_at = now() where enrolment_id = p_enrolment;
  elsif not v_waiting and v_row.paused_at is not null then
    update public.intakes
      set due_at = due_at + (now() - paused_at), paused_at = null
      where enrolment_id = p_enrolment;
  end if;
end;
$$;

create function public.intake_questions_clock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.intake_clock(coalesce(new.enrolment_id, old.enrolment_id));
  return null;
end;
$$;

create trigger intake_questions_clock
  after insert or update of answered_at or delete on public.intake_questions
  for each row execute function public.intake_questions_clock();

create function public.intakes_clock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.intake_clock(new.enrolment_id);
  return null;
end;
$$;

create trigger intakes_clock
  after update of status on public.intakes
  for each row when (old.status is distinct from new.status)
  execute function public.intakes_clock();

-- A place that no longer belongs to a person keeps no form.
create function public.enrolments_forget_intake()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.intakes where enrolment_id = new.id;
  return null;
end;
$$;

create trigger enrolments_forget_intake
  after update on public.enrolments
  for each row when (old.user_id is not null and new.user_id is null)
  execute function public.enrolments_forget_intake();

alter table public.intakes enable row level security;
alter table public.intake_questions enable row level security;
revoke all on public.intakes, public.intake_questions from anon, authenticated;
revoke all on function public.intake_clock(uuid) from public, anon, authenticated;
revoke all on function public.intake_questions_clock() from public, anon, authenticated;
revoke all on function public.intakes_clock() from public, anon, authenticated;
revoke all on function public.enrolments_forget_intake() from public, anon, authenticated;

-- Two more things people can agree to, in the same log as the others (PRIV-03).
alter table public.consents drop constraint consents_kind_check;
alter table public.consents add constraint consents_kind_check check (kind in (
  'recruiter_visibility', 'recruiter_contact', 'job_alerts', 'newsletter',
  'interview', 'interview_recording', 'interview_proctoring', 'interview_share_results',
  'interview_share_recording', 'application_updates', 'job_invites', 'applicant_digest',
  'review_digest', 'programme_processing', 'offers_contact'
));

-- The bell tells a customer that the team has a question. It isn't emailed yet
-- (KL-04).
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'application_status', 'new_application', 'company_approved', 'company_rejected',
  'colleague_joined', 'job_invite', 'interview_reviewed', 'programme_question'
));

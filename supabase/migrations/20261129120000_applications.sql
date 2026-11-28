-- Applications to affiliated jobs and in-app notifications (roadmap 4.3,
-- ADR 0012). A candidate applies with a CV version, answers to the job's
-- screening questions and an optional note; the company moves the
-- application through new, shortlisted, rejected and hired. Applying shares
-- the candidate's profile, contact details and that CV with the company.
-- apps/api writes these tables (service role) after its checks; people read
-- their own rows through row-level security. Notifications are created by
-- triggers here, so every way of changing a status notifies the same way.

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  posting_id uuid not null references public.job_postings (id) on delete cascade,
  -- Copied from the posting so company access is a simple check.
  company_id uuid not null references public.companies (id) on delete cascade,
  candidate_id uuid not null references auth.users (id) on delete cascade,
  -- The CV version sent. If the candidate deletes that CV, the company loses it too.
  cv_version_id uuid references public.cv_versions (id) on delete set null,
  note text check (char_length(note) <= 1000),
  -- [{"question": ..., "answer": ...}], one per screening question.
  answers jsonb not null default '[]'::jsonb check (
    jsonb_typeof(answers) = 'array' and jsonb_array_length(answers) <= 3
  ),
  stage text not null default 'new' check (stage in ('new', 'shortlisted', 'rejected', 'hired')),
  stage_changed_at timestamptz,
  withdrawn_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (posting_id, candidate_id)
);

comment on table public.applications is
  'Candidates'' applications to affiliated jobs and their pipeline stage (roadmap 4.3).';

create index applications_candidate on public.applications (candidate_id, created_at desc);
create index applications_posting on public.applications (posting_id, created_at);
create index applications_company on public.applications (company_id);

create trigger applications_touch_updated_at
  before update on public.applications
  for each row execute function public.touch_updated_at();

-- What happened to an application, and who did it.
create table public.application_events (
  id bigint generated always as identity primary key,
  application_id uuid not null references public.applications (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  kind text not null check (kind in ('applied', 'stage', 'withdrawn')),
  stage text check (stage in ('new', 'shortlisted', 'rejected', 'hired')),
  created_at timestamptz not null default now()
);

create index application_events_application on public.application_events (application_id, created_at);

-- In-app notifications (emails come in Phase 8).
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in (
    'application_status', 'new_application', 'company_approved', 'company_rejected',
    'colleague_joined'
  )),
  title text not null check (char_length(title) between 1 and 300),
  body text check (char_length(body) <= 500),
  -- A path on this site.
  href text check (href ~ '^/[A-Za-z0-9/_?=&.#-]*$' and char_length(href) <= 300),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.notifications is 'In-app notifications (roadmap 4.3; email in Phase 8).';

create index notifications_user on public.notifications (user_id, created_at desc);
create index notifications_unread on public.notifications (user_id) where read_at is null;

-- Row-level security.
alter table public.applications enable row level security;
alter table public.application_events enable row level security;
alter table public.notifications enable row level security;

create policy "applications: candidates read their own"
  on public.applications for select to authenticated
  using (candidate_id = (select auth.uid()));

-- Only approved companies see applicants (pending ones cannot see candidates).
create policy "applications: approved companies read theirs"
  on public.applications for select to authenticated
  using (
    company_id = (select public.my_company_id())
    and exists (select 1 from public.companies c where c.id = company_id and c.status = 'approved')
  );

create policy "application_events: readable with the application"
  on public.application_events for select to authenticated
  using (exists (select 1 from public.applications a where a.id = application_id));

create policy "notifications: read own"
  on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));

create policy "notifications: mark own as read"
  on public.notifications for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.applications, public.application_events, public.notifications from anon;
revoke insert, update, delete, truncate on public.applications, public.application_events
  from authenticated;
revoke insert, update, delete, truncate on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Applies p_user to an affiliated job, in one step. Checks the job is open
-- (published, company approved, not past its deadline), the CV version is
-- theirs and the answers match the questions. Raises 'not_a_candidate',
-- 'job_not_open', 'cv_not_yours', 'answers_mismatch' or 'already_applied'.
-- Called by apps/api only.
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

  insert into public.applications (posting_id, company_id, candidate_id, cv_version_id, note, answers)
  values (
    p.id, p.company_id, p_user, p_cv_version, nullif(btrim(p_note), ''),
    coalesce((
      select jsonb_agg(jsonb_build_object('question', q.value #>> '{}', 'answer', btrim(a.answer)) order by q.ordinality)
      from jsonb_array_elements(questions) with ordinality q
      join unnest(p_answers) with ordinality a (answer, ordinality) using (ordinality)
    ), '[]'::jsonb)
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

-- Notifications ------------------------------------------------------------

-- A new application: every recruiter of the company hears about it.
create or replace function public.applications_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  job_title text;
  company_name text;
  person text;
begin
  select jp.title, c.name into job_title, company_name
  from public.job_postings jp join public.companies c on c.id = jp.company_id
  where jp.id = new.posting_id;

  if tg_op = 'INSERT' then
    select coalesce(nullif(full_name, ''), 'A candidate') into person
    from public.profiles where id = new.candidate_id;
    insert into public.notifications (user_id, kind, title, href)
    select m.user_id, 'new_application',
      left(coalesce(person, 'A candidate') || ' applied for ' || job_title, 300),
      '/recruiter/jobs/' || new.posting_id || '/applicants'
    from public.company_members m where m.company_id = new.company_id;
  elsif new.stage is distinct from old.stage and new.withdrawn_at is null then
    insert into public.notifications (user_id, kind, title, body, href)
    values (
      new.candidate_id, 'application_status',
      left(case new.stage
        when 'shortlisted' then 'You''re shortlisted for ' || job_title
        when 'hired' then company_name || ' wants to hire you as ' || job_title
        when 'rejected' then 'Update on your application for ' || job_title
        else 'Your application for ' || job_title || ' is back under review'
      end, 300),
      left(case new.stage
        when 'shortlisted' then company_name || ' shortlisted your application. They may contact you.'
        when 'hired' then company_name || ' marked you as hired. Look out for their message.'
        when 'rejected' then company_name || ' decided not to move forward this time.'
        else null
      end, 500),
      '/app/applications'
    );
  end if;
  return null;
end;
$$;

create trigger applications_notify
  after insert or update of stage on public.applications
  for each row execute function public.applications_notify();

-- A company's review: its recruiters hear the result.
create or replace function public.companies_notify_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status and new.status in ('approved', 'rejected') then
    insert into public.notifications (user_id, kind, title, body, href)
    select m.user_id,
      case new.status when 'approved' then 'company_approved' else 'company_rejected' end,
      left(case new.status
        when 'approved' then new.name || ' is approved: you can publish jobs'
        else new.name || ' wasn''t approved'
      end, 300),
      case new.status when 'rejected' then left(new.review_note, 500) else null end,
      '/recruiter'
    from public.company_members m where m.company_id = new.id;
  end if;
  return null;
end;
$$;

create trigger companies_notify_review
  after update of status on public.companies
  for each row execute function public.companies_notify_review();

-- A colleague joins: the company admins hear about it.
create or replace function public.company_members_notify_join()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  person text;
begin
  select coalesce(nullif(full_name, ''), 'A colleague') into person
  from public.profiles where id = new.user_id;
  insert into public.notifications (user_id, kind, title, href)
  select m.user_id, 'colleague_joined',
    left(coalesce(person, 'A colleague') || ' joined your company on Hyperlynx', 300),
    '/recruiter/company#colleagues'
  from public.company_members m
  where m.company_id = new.company_id and m.company_role = 'admin' and m.user_id <> new.user_id;
  return null;
end;
$$;

create trigger company_members_notify_join
  after insert on public.company_members
  for each row execute function public.company_members_notify_join();

revoke execute on function public.applications_notify() from public, anon, authenticated;
revoke execute on function public.companies_notify_review() from public, anon, authenticated;
revoke execute on function public.company_members_notify_join() from public, anon, authenticated;

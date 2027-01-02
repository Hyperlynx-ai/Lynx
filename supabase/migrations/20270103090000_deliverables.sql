-- What a Core customer gets from us (chunk 9.4, ADR 0017): a CV for each of
-- their three job postings, a LinkedIn document and a 90-day roadmap.
--
-- Lynx drafts them at night (services/ai/lynx_ai/results) from the form, the CV
-- and the LinkedIn profile, and notes for every sentence where it comes from.
-- Nothing here reaches the customer: two people approve a draft first (9.5).
--
-- Only the API and the nightly job read or write these tables.

create table public.deliverables (
  id uuid primary key default gen_random_uuid(),
  -- With the form, its drafts go too.
  enrolment_id uuid not null references public.intakes (enrolment_id) on delete cascade,
  kind text not null check (kind in ('cv', 'linkedin', 'roadmap')),
  -- Which of the three job postings a CV is for; 0 for the other two kinds.
  target smallint not null default 0,
  -- Nights in a row without a draft, since the customer last told us something.
  failures smallint not null default 0 check (failures >= 0),
  failed_at timestamptz,
  -- The team wants a new draft.
  again_at timestamptz,
  created_at timestamptz not null default now(),
  constraint deliverables_target check (
    case when kind = 'cv' then target between 1 and 3 else target = 0 end
  ),
  constraint deliverables_one_each unique (enrolment_id, kind, target)
);

comment on table public.deliverables is
  'The five things a Core customer gets: three CVs, a LinkedIn document and a roadmap.';

create table public.deliverable_versions (
  id uuid primary key default gen_random_uuid(),
  deliverable_id uuid not null references public.deliverables (id) on delete cascade,
  version integer not null check (version > 0),
  -- What the team has edited is never written over by Lynx.
  author text not null default 'lynx' check (author in ('lynx', 'team')),
  -- CvDraft, LinkedinDoc or RoadmapDoc (packages/shared/src/results.ts).
  data jsonb not null
    check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 524288),
  -- Every sentence with the customer's own words behind it (Check[]).
  checks jsonb not null default '[]'
    check (jsonb_typeof(checks) = 'array' and pg_column_size(checks) <= 1048576),
  -- How many of them nothing stands behind.
  open_checks integer not null default 0 check (open_checks >= 0),
  -- When the customer last told us something, as of this draft.
  facts_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint deliverable_versions_number unique (deliverable_id, version)
);

comment on table public.deliverable_versions is
  'Drafts of a customer''s results, the newest last. Internal until two people approve one.';

alter table public.deliverables enable row level security;
alter table public.deliverable_versions enable row level security;
revoke all on public.deliverables, public.deliverable_versions from anon, authenticated;

-- Where each of the five stands, for one customer or for all with a form:
--   waiting  the customer still has to send the form or answer a question
--   due      Lynx writes it on its next run
--   failed   three runs couldn't write it; the team has to ask for another try
--   ready    there is a draft of what the customer told us last
create function public.draft_states(p_enrolment uuid default null)
returns table (
  enrolment_id uuid,
  kind text,
  target smallint,
  state text,
  facts_at timestamptz,
  due_at timestamptz,
  deliverable_id uuid,
  version_id uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.enrolment_id, item.kind, item.target,
    case
      when i.status = 'draft' or i.paused_at is not null or e.status <> 'joined' then 'waiting'
      when wanted.since is null then 'ready'
      when d.failures >= 3 and d.failed_at >= wanted.since then 'failed'
      else 'due'
    end,
    told.at, i.due_at, d.id, v.id
  from public.intakes i
  join public.enrolments e on e.id = i.enrolment_id
  cross join (values ('cv', 1::smallint), ('cv', 2::smallint), ('cv', 3::smallint),
    ('linkedin', 0::smallint), ('roadmap', 0::smallint)) as item (kind, target)
  cross join lateral (
    select greatest(i.submitted_at, max(q.answered_at)) as at
    from public.intake_questions q where q.enrolment_id = i.enrolment_id
  ) told
  left join public.deliverables d
    on d.enrolment_id = i.enrolment_id and d.kind = item.kind and d.target = item.target
  left join lateral (
    select * from public.deliverable_versions dv
    where dv.deliverable_id = d.id order by dv.version desc limit 1
  ) v on true
  -- Since when a new draft is wanted; null when there is nothing to write.
  cross join lateral (
    select case
      when v.id is null or d.again_at > v.created_at then greatest(told.at, d.again_at)
      when v.author = 'lynx' and told.at > v.facts_at then told.at
    end as since
  ) wanted
  where p_enrolment is null or i.enrolment_id = p_enrolment;
$$;

-- Keeps a draft, unless the customer told us something new while it was being
-- written, or the team has started to edit: null then.
create function public.draft_add(
  p_enrolment uuid,
  p_kind text,
  p_target smallint,
  p_facts_at timestamptz,
  p_data jsonb,
  p_checks jsonb,
  p_open_checks integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deliverable uuid;
  v_version uuid;
begin
  perform 1 from public.intakes where enrolment_id = p_enrolment for update;
  if not exists (
    select 1 from public.draft_states(p_enrolment) s
    where s.kind = p_kind and s.target = p_target and s.state in ('due', 'failed')
      and s.facts_at = p_facts_at
  ) then
    return null;
  end if;

  insert into public.deliverables (enrolment_id, kind, target)
    values (p_enrolment, p_kind, p_target)
    on conflict on constraint deliverables_one_each
      do update set failures = 0, failed_at = null
    returning id into v_deliverable;
  insert into public.deliverable_versions
      (deliverable_id, version, data, checks, open_checks, facts_at)
    select v_deliverable, coalesce(max(version), 0) + 1, p_data, p_checks, p_open_checks,
      p_facts_at
    from public.deliverable_versions where deliverable_id = v_deliverable
    returning id into v_version;
  return v_version;
end;
$$;

-- Counts a run that couldn't write a draft. What happened before the customer's
-- last change, or before the team asked again, no longer counts.
create function public.draft_failed(
  p_enrolment uuid,
  p_kind text,
  p_target smallint,
  p_facts_at timestamptz
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.deliverables as d (enrolment_id, kind, target, failures, failed_at)
    select p_enrolment, p_kind, p_target, 1, now()
    where exists (select 1 from public.intakes where enrolment_id = p_enrolment)
    on conflict on constraint deliverables_one_each do update set
      failures = case when d.failed_at >= greatest(p_facts_at, d.again_at)
        then d.failures + 1 else 1 end,
      failed_at = now();
$$;

-- Asks for a new draft of one of the five. False while the customer still owes
-- us something, or when one is on its way already.
create function public.draft_again(p_enrolment uuid, p_kind text, p_target smallint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.intakes where enrolment_id = p_enrolment for update;
  if not exists (
    select 1 from public.draft_states(p_enrolment) s
    where s.kind = p_kind and s.target = p_target and s.state in ('ready', 'failed')
  ) then
    return false;
  end if;
  update public.deliverables set again_at = now()
    where enrolment_id = p_enrolment and kind = p_kind and target = p_target;
  return true;
end;
$$;

revoke all on function public.draft_states(uuid) from public, anon, authenticated;
revoke all on function
  public.draft_add(uuid, text, smallint, timestamptz, jsonb, jsonb, integer)
  from public, anon, authenticated;
revoke all on function public.draft_failed(uuid, text, smallint, timestamptz)
  from public, anon, authenticated;
revoke all on function public.draft_again(uuid, text, smallint)
  from public, anon, authenticated;
grant execute on function public.draft_states(uuid) to service_role;
grant execute on function public.draft_again(uuid, text, smallint) to service_role;

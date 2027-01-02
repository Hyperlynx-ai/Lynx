-- Run with: pnpm db:test
begin;
select plan(31);

-- Synthetic people only (policy PRIV-01).
insert into auth.users (id, email, raw_user_meta_data) values
  ('de000000-0000-0000-0000-000000000001', 'asha.results@example.test', '{}'),
  ('de000000-0000-0000-0000-000000000002', 'ben.results@example.test', '{}');
insert into public.customer_sources (id, kind, name) values
  ('de000000-0000-0000-0000-0000000000a1', 'partner', 'Sample Results Partner');
insert into public.enrolments (id, programme_id, source_id, email, user_id, status, joined_at)
values
  ('de000000-0000-0000-0000-0000000000c1', 'core-dubai', 'de000000-0000-0000-0000-0000000000a1',
    'asha.results@example.test', 'de000000-0000-0000-0000-000000000001', 'joined', now()),
  ('de000000-0000-0000-0000-0000000000c2', 'core-dubai', 'de000000-0000-0000-0000-0000000000a1',
    'ben.results@example.test', 'de000000-0000-0000-0000-000000000002', 'joined', now());
insert into public.intakes (enrolment_id, user_id, answers) values
  ('de000000-0000-0000-0000-0000000000c1', 'de000000-0000-0000-0000-000000000001', '{}'),
  ('de000000-0000-0000-0000-0000000000c2', 'de000000-0000-0000-0000-000000000002', '{}');

create function pg_temp.state(p_kind text, p_target int default 0) returns text language sql as $$
  select state from public.draft_states('de000000-0000-0000-0000-0000000000c1')
  where kind = p_kind and target = p_target;
$$;
create function pg_temp.told() returns timestamptz language sql as $$
  select facts_at from public.draft_states('de000000-0000-0000-0000-0000000000c1') limit 1;
$$;
create function pg_temp.add(p_kind text, p_target int, p_told timestamptz default pg_temp.told())
returns uuid language sql as $$
  select public.draft_add('de000000-0000-0000-0000-0000000000c1', p_kind, p_target::smallint,
    p_told, '{"a": 1}', '[]', 2);
$$;
create function pg_temp.fail() returns void language sql as $$
  select public.draft_failed('de000000-0000-0000-0000-0000000000c1', 'roadmap', 0::smallint,
    pg_temp.told());
$$;
-- Everything that has happened so far was that much earlier (in a test, now()
-- stands still).
create function pg_temp.later(p_time interval) returns void language sql as $$
  update public.intakes set submitted_at = submitted_at - p_time, started_at = started_at - p_time
    where enrolment_id = 'de000000-0000-0000-0000-0000000000c1';
  update public.intake_questions set answered_at = answered_at - p_time;
  update public.deliverables set failed_at = failed_at - p_time, again_at = again_at - p_time;
  update public.deliverable_versions
    set created_at = created_at - p_time, facts_at = facts_at - p_time;
$$;

select is((select count(*) from public.draft_states('de000000-0000-0000-0000-0000000000c1')),
  5::bigint, 'a customer gets three CVs, a LinkedIn document and a roadmap');
select is(pg_temp.state('cv', 1), 'waiting', 'nothing is written before the form is sent');

update public.intakes set status = 'submitted', submitted_at = now(), started_at = now(),
  due_at = now() + interval '14 days', cv_data = '{}', linkedin_name = 'Profile.pdf',
  linkedin_path = 'de000000-0000-0000-0000-000000000001/profile.pdf'
  where enrolment_id = 'de000000-0000-0000-0000-0000000000c1';
select is((select count(*) from public.draft_states() where state = 'due'
    and enrolment_id::text like 'de000000%'), 5::bigint, 'then all five are due');
select is(pg_temp.told(), now(), 'from what the form says');

-- Writing.
select isnt(pg_temp.add('cv', 2), null, 'a draft is kept');
select is(pg_temp.state('cv', 2), 'ready', 'and is ready');
select is(pg_temp.state('cv', 1), 'due', 'the others are still due');
select is(pg_temp.add('cv', 2), null, 'nobody writes the same one twice');
select is(pg_temp.add('roadmap', 0, now() - interval '1 minute'), null,
  'a draft of what the customer has changed since is not kept');
select throws_ok(
  $$insert into public.deliverables (enrolment_id, kind, target)
    values ('de000000-0000-0000-0000-0000000000c1', 'cv', 0)$$,
  '23514', null, 'a CV is for one of the three postings');
select throws_ok(
  $$insert into public.deliverables (enrolment_id, kind, target)
    values ('de000000-0000-0000-0000-0000000000c1', 'roadmap', 1)$$,
  '23514', null, 'there is one roadmap');

-- The customer tells us more.
select pg_temp.later('1 day');
insert into public.intake_questions (enrolment_id, question) values
  ('de000000-0000-0000-0000-0000000000c1', 'How many people did you lead?');
select is(pg_temp.state('cv', 2), 'waiting', 'while we wait for an answer, nothing is written');
select is(pg_temp.add('cv', 1), null, 'and nothing is kept');
update public.intake_questions set answer = 'Four', answered_at = now()
  where enrolment_id = 'de000000-0000-0000-0000-0000000000c1';
select is(pg_temp.state('cv', 2), 'due', 'an answer makes a new draft due');
select isnt(pg_temp.add('cv', 2), null, 'which is kept');
select is((select array_agg(version order by version) from public.deliverable_versions v
    join public.deliverables d on d.id = v.deliverable_id
    where d.enrolment_id = 'de000000-0000-0000-0000-0000000000c1'), array[1, 2],
  'next to the first');

-- What the team has edited stays.
select pg_temp.later('1 day');
update public.deliverable_versions set author = 'team' where version = 2;
insert into public.intake_questions (enrolment_id, question, answer, answered_at) values
  ('de000000-0000-0000-0000-0000000000c1', 'And since when?', '2024', now());
select is(pg_temp.state('cv', 2), 'ready', 'Lynx doesn''t write over the team''s edits');
select is(public.draft_again('de000000-0000-0000-0000-0000000000c1', 'cv', 2::smallint), true,
  'unless the team asks for a new draft');
select is(pg_temp.state('cv', 2), 'due', 'which is due then');
select is(public.draft_again('de000000-0000-0000-0000-0000000000c1', 'cv', 2::smallint), false,
  'asking twice changes nothing');

-- A draft that can't be written.
select pg_temp.fail(), pg_temp.fail();
select is(pg_temp.state('roadmap'), 'due', 'after two failed runs there is another try');
select pg_temp.fail();
select is(pg_temp.state('roadmap'), 'failed', 'after three Lynx gives up');
select pg_temp.later('1 day');
select is(public.draft_again('de000000-0000-0000-0000-0000000000c1', 'roadmap', 0::smallint),
  true, 'the team can ask for another try');
select is(pg_temp.state('roadmap'), 'due', 'which is due');
select pg_temp.fail();
select is((select failures from public.deliverables where kind = 'roadmap'
    and enrolment_id = 'de000000-0000-0000-0000-0000000000c1'), 1::smallint,
  'and the count starts again');

-- A cancelled place.
update public.enrolments set status = 'cancelled'
  where id = 'de000000-0000-0000-0000-0000000000c1';
select is(pg_temp.state('linkedin'), 'waiting', 'nothing is written for a cancelled place');

-- Who may see it: nobody but the API.
set local role authenticated;
set local request.jwt.claims to '{"sub": "de000000-0000-0000-0000-000000000001"}';
select throws_ok('select * from public.deliverables', '42501', null,
  'customers can''t read what isn''t approved');
select throws_ok('select * from public.deliverable_versions', '42501', null, 'nor its drafts');
select throws_ok('select * from public.draft_states()', '42501', null, 'nor where they stand');
reset role;

-- Forgetting a person.
update public.enrolments set email = null where id = 'de000000-0000-0000-0000-0000000000c1';
select is((select count(*) from public.deliverables
    where enrolment_id = 'de000000-0000-0000-0000-0000000000c1'), 0::bigint,
  'erasing a customer erases their drafts');
select is((select count(*) from public.deliverable_versions
    where data = '{"a": 1}'), 0::bigint, 'with every version');

select * from finish();
rollback;

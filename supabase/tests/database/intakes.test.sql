-- Run with: pnpm db:test
begin;
select plan(28);

-- Synthetic people only (policy PRIV-01).
insert into auth.users (id, email, raw_user_meta_data) values
  ('dd000000-0000-0000-0000-000000000001', 'asha.intake@example.test', '{}'),
  ('dd000000-0000-0000-0000-000000000002', 'ben.intake@example.test', '{}');
insert into public.customer_sources (id, kind, name) values
  ('dd000000-0000-0000-0000-0000000000a1', 'partner', 'Sample Intake Partner');
insert into public.enrolments (id, programme_id, source_id, email, user_id, status, joined_at)
values
  ('dd000000-0000-0000-0000-0000000000c1', 'core-dubai', 'dd000000-0000-0000-0000-0000000000a1',
    'asha.intake@example.test', 'dd000000-0000-0000-0000-000000000001', 'joined', now()),
  ('dd000000-0000-0000-0000-0000000000c2', 'core-dubai', 'dd000000-0000-0000-0000-0000000000a1',
    'ben.intake@example.test', 'dd000000-0000-0000-0000-000000000002', 'joined', now());

create function pg_temp.asha() returns public.intakes language sql as $$
  select * from public.intakes where enrolment_id = 'dd000000-0000-0000-0000-0000000000c1';
$$;
create function pg_temp.ask(p_question text) returns uuid language sql as $$
  insert into public.intake_questions (enrolment_id, question)
  values ('dd000000-0000-0000-0000-0000000000c1', p_question) returning id;
$$;
create function pg_temp.answer(p_question text) returns void language sql as $$
  update public.intake_questions set answer = 'Yes', answered_at = now()
  where enrolment_id = 'dd000000-0000-0000-0000-0000000000c1' and question = p_question;
$$;
-- The pause began that long ago (inside a test, now() stands still).
create function pg_temp.waited(p_time interval) returns void language sql as $$
  update public.intakes set paused_at = now() - p_time
  where enrolment_id = 'dd000000-0000-0000-0000-0000000000c1';
$$;

insert into public.intakes (enrolment_id, user_id, answers) values
  ('dd000000-0000-0000-0000-0000000000c1', 'dd000000-0000-0000-0000-000000000001', '{}'),
  ('dd000000-0000-0000-0000-0000000000c2', 'dd000000-0000-0000-0000-000000000002', '{}');

select is((pg_temp.asha()).status, 'draft', 'a form starts as a draft');
select is((pg_temp.asha()).due_at, null, 'a draft has no delivery date');
select is((pg_temp.asha()).may_contact, false, 'nobody agrees to other offers by default');
select throws_ok(
  $$update public.intakes set status = 'submitted', submitted_at = now(), started_at = now(),
    due_at = now() where enrolment_id = 'dd000000-0000-0000-0000-0000000000c1'$$,
  '23514', null, 'a form without its documents can''t be sent');
select throws_ok(
  $$update public.intakes set linkedin_path = 'dd000000-0000-0000-0000-000000000002/x.pdf',
    linkedin_name = 'x.pdf' where enrolment_id = 'dd000000-0000-0000-0000-0000000000c1'$$,
  '23514', null, 'the PDF has to be in the customer''s own folder');

select lives_ok(
  $$update public.intakes set status = 'submitted', submitted_at = now(), started_at = now(),
    due_at = now() + interval '14 days', cv_data = '{}',
    linkedin_path = 'dd000000-0000-0000-0000-000000000001/profile.pdf',
    linkedin_name = 'Profile.pdf'
    where enrolment_id = 'dd000000-0000-0000-0000-0000000000c1'$$,
  'a complete form can be sent');
select is((pg_temp.asha()).due_at, now() + interval '14 days', 'the results are due in 14 days');
select is((pg_temp.asha()).paused_at, null, 'the clock runs');

-- Questions stop it.
select pg_temp.ask('How many people were in your team?');
select is((pg_temp.asha()).paused_at, now(), 'a question stops the clock');
select pg_temp.waited('3 days');
select pg_temp.ask('Do you have a driving licence?');
select is((pg_temp.asha()).paused_at, now() - interval '3 days',
  'a second question doesn''t start the pause again');
select pg_temp.answer('How many people were in your team?');
select is((pg_temp.asha()).paused_at, now() - interval '3 days',
  'one open question keeps it stopped');
select is((pg_temp.asha()).due_at, now() + interval '14 days', 'the date hasn''t moved yet');
select pg_temp.answer('Do you have a driving licence?');
select is((pg_temp.asha()).paused_at, null, 'the last answer starts the clock again');
select is((pg_temp.asha()).due_at, now() + interval '17 days',
  'the delivery date moves by the time we waited');

select pg_temp.ask('Asked by mistake');
select pg_temp.waited('1 day');
delete from public.intake_questions where question = 'Asked by mistake'
  and enrolment_id = 'dd000000-0000-0000-0000-0000000000c1';
select is((pg_temp.asha()).paused_at, null, 'taking a question back starts the clock again');
select is((pg_temp.asha()).due_at, now() + interval '18 days', 'and counts the day it was open');

-- A form given back to the customer.
update public.intakes set status = 'draft'
  where enrolment_id = 'dd000000-0000-0000-0000-0000000000c1';
select is((pg_temp.asha()).paused_at, now(), 'giving the form back stops the clock');
select pg_temp.ask('Which CV is the right one?');
select pg_temp.waited('2 days');
update public.intakes set status = 'submitted', submitted_at = now()
  where enrolment_id = 'dd000000-0000-0000-0000-0000000000c1';
select is((pg_temp.asha()).paused_at, now() - interval '2 days',
  'sending it again changes nothing while a question is open');
select pg_temp.answer('Which CV is the right one?');
select is((pg_temp.asha()).due_at, now() + interval '20 days',
  'the 14 days go on where they stopped');

select is((select count(*) from public.intakes where due_at is not null and user_id =
    'dd000000-0000-0000-0000-000000000002'), 0::bigint, 'another customer''s clock is untouched');
select throws_ok(
  $$update public.intake_questions set answer = 'x', answered_at = null
    where enrolment_id = 'dd000000-0000-0000-0000-0000000000c1'$$,
  '23514', null, 'an answer has a time');

-- Consents and the bell.
select lives_ok(
  $$insert into public.consents (user_id, kind, granted, text_version) values
    ('dd000000-0000-0000-0000-000000000001', 'programme_processing', true, 'test'),
    ('dd000000-0000-0000-0000-000000000001', 'offers_contact', false, 'test')$$,
  'both consents of the form are logged');
insert into public.notifications (user_id, kind, title, href) values
  ('dd000000-0000-0000-0000-000000000001', 'programme_question', 'Our team has a question',
    '/app/program');
select is((select count(*) from public.emails
    where user_id = 'dd000000-0000-0000-0000-000000000001'), 0::bigint,
  'the bell''s question isn''t emailed yet');

-- Who may see it: nobody but the API.
set local role authenticated;
set local request.jwt.claims to '{"sub": "dd000000-0000-0000-0000-000000000001"}';
select throws_ok('select * from public.intakes', '42501', null,
  'customers don''t read the table themselves');
select throws_ok('select * from public.intake_questions', '42501', null,
  'nor the questions');
reset role;

-- Forgetting a person.
update public.enrolments set email = null where id = 'dd000000-0000-0000-0000-0000000000c1';
select is((select count(*) from public.intakes
    where enrolment_id = 'dd000000-0000-0000-0000-0000000000c1'), 0::bigint,
  'erasing a customer erases their form');
delete from auth.users where id = 'dd000000-0000-0000-0000-000000000002';
select is((select count(*) from public.intakes
    where enrolment_id = 'dd000000-0000-0000-0000-0000000000c2'), 0::bigint,
  'deleting an account deletes the form');
select is((select status from public.enrolments
    where id = 'dd000000-0000-0000-0000-0000000000c2'), 'cancelled', 'and the place is free');

select * from finish();
rollback;

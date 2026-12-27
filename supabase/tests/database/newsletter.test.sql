-- Run with: pnpm db:test
begin;
select plan(18);

-- Whatever the local database already holds stays out of the way (rolled back).
delete from public.emails;
update public.candidates set job_alerts = false, newsletter = false;

-- Synthetic users only (policy PRIV-01).
insert into auth.users (id, email, email_confirmed_at) values
  ('f1000000-0000-0000-0000-000000000001', 'nia@people.hyperlynx.ai', now()),
  ('f1000000-0000-0000-0000-000000000002', 'oli@example.test', now()),
  ('f1000000-0000-0000-0000-000000000003', 'una@people.hyperlynx.ai', null),
  ('f1000000-0000-0000-0000-000000000004', 'raj@people.hyperlynx.ai', now());
insert into public.candidates (user_id, newsletter, job_alerts, onboarded_at) values
  ('f1000000-0000-0000-0000-000000000001', true, true, now()),
  ('f1000000-0000-0000-0000-000000000002', true, false, now()),
  ('f1000000-0000-0000-0000-000000000003', true, false, now()),
  ('f1000000-0000-0000-0000-000000000004', false, false, now());

insert into public.job_sources (id, name, kind) values ('newstest', 'News test', 'api');
insert into public.jobs (id, source_id, external_id, url, title, dedupe_key) values
  ('f2000000-0000-0000-0000-000000000001', 'newstest', '1', 'https://jobs.example/1', 'News job 1', 'newstest1'),
  ('f2000000-0000-0000-0000-000000000002', 'newstest', '2', 'https://jobs.example/2', 'News job 2', 'newstest2');
insert into public.job_matches (user_id, job_id, rank, score, label) values
  ('f1000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000001', 1, 0.9, 'strong'),
  ('f1000000-0000-0000-0000-000000000001', 'f2000000-0000-0000-0000-000000000002', 2, 0.8, 'strong');

-- A Tuesday on which the first person's alert is due too.
create temp table d as
  select t::date as issue from generate_series(date '2027-01-05', date '2027-01-12', interval '7 days') t
  where ((t::date - date '2026-01-01') & 1)
    = (hashtext('f1000000-0000-0000-0000-000000000001') & 1);

select results_eq(
  $$ select public.newsletter_due((select issue from d), 10) $$,
  $$ values ('f1000000-0000-0000-0000-000000000001'::uuid) $$,
  'due: asked for it, confirmed, not a test address');
select is((select count(*)::int from public.newsletter_due((select issue from d), 10, true)), 2,
  '... and test addresses when asked');

create temp table content as select '{
  "intro": "Two new roles.",
  "jobs": [{"id": "f2000000-0000-0000-0000-000000000001", "title": "News job 1"}],
  "tip": {"about": "cv", "title": "Add a number to your last role", "text": "Say how many."}
}'::jsonb as data;

select throws_ok(
  $$ select public.newsletter_add('f1000000-0000-0000-0000-000000000001', '2027-01-06', (select data from content)) $$,
  '22023', 'newsletter_not_a_tuesday', 'issues are for Tuesdays');
select ok(public.newsletter_add('f1000000-0000-0000-0000-000000000001', (select issue from d), (select data from content)),
  'an issue is added');
select ok(not public.newsletter_add('f1000000-0000-0000-0000-000000000001', (select issue from d), (select data from content)),
  '... once');
select ok(not public.newsletter_add('f1000000-0000-0000-0000-000000000004', (select issue from d), (select data from content)),
  '... and not for someone who doesn''t want it');
select is((select count(*)::int from public.newsletter_due((select issue from d), 10)), 0, 'nobody is left');
select is(
  (select (send_after at time zone 'Asia/Kolkata')::text from public.emails where kind = 'newsletter'),
  (select issue || ' 09:00:00' from d), 'it waits until 09:00 in India');
select is((select data ->> 'issue' from public.emails where kind = 'newsletter'),
  (select issue::text from d), '... and knows its Tuesday, for the note');
select is((select about || ': ' || title from public.newsletter_tips), 'cv: Add a number to your last role',
  'its tip is remembered');
select is((select count(*)::int from public.emails_claim(10, 100)), 0, 'nothing goes out before Tuesday');

select is(public.emails_queue_job_alerts((select issue from d)), 0, 'no alert on the newsletter''s day');
update public.emails set status = 'sent', data = '{}'::jsonb where kind = 'newsletter';
select is((select array_agg(job_id::text) from public.emailed_jobs),
  array['f2000000-0000-0000-0000-000000000001'], 'its jobs count as shown once it is sent');
select is(public.emails_queue_job_alerts((select issue + 2 from d)), 1, 'the next alert comes two days later');
select is((select data #>> '{jobs,0,title}' from public.emails where kind = 'job_alert'), 'News job 2',
  '... with other jobs');

select throws_ok(
  $$ insert into public.newsletter_notes (issue_date, body) values ('2027-01-06', 'Hello') $$,
  '23514', null, 'notes are for Tuesdays');

set local role authenticated;
set local request.jwt.claims = '{"sub": "f1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select throws_ok('select * from public.newsletter_notes', '42501', null, 'signed-in users can''t read notes');
select throws_ok('select * from public.newsletter_tips', '42501', null, '... or the tips table');
reset role;

select * from finish();
rollback;

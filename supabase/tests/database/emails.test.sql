-- Run with: pnpm db:test
begin;
select plan(30);

-- Whatever the local database already holds stays out of the way (rolled back).
delete from public.emails;

-- Synthetic users only (policy PRIV-01).
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('d1000000-0000-0000-0000-000000000001', 'ada@mail-co.test', now(), '{"role": "recruiter", "full_name": "Ada Recruiter"}'),
  ('d1000000-0000-0000-0000-000000000002', 'nia@example.test', now(), '{"full_name": "Nia Candidate"}'),
  ('d1000000-0000-0000-0000-000000000003', 'oli@example.test', null, '{"full_name": "Oli Candidate"}'),
  ('d1000000-0000-0000-0000-000000000004', 'ben@example.test', now(), '{"full_name": "Ben Admin"}');
update public.profiles set role = 'admin' where id = 'd1000000-0000-0000-0000-000000000004';
insert into public.candidates (user_id, job_alerts) values
  ('d1000000-0000-0000-0000-000000000002', true);

create function pg_temp.sent(p_user text) returns setof public.emails language sql as $$
  select * from public.emails where user_id = p_user::uuid order by created_at, id
$$;

-- Events fill the queue.
select public.company_create('d1000000-0000-0000-0000-000000000001', 'Mail Co', 'https://mail-co.test',
  'mail-co.test', 'mail-co.test', true, 'AE', null);
select is((select count(*)::int from public.emails), 0, 'a new company sends nothing by itself');
update public.companies set status = 'approved' where email_domain = 'mail-co.test';
select is((select kind from pg_temp.sent('d1000000-0000-0000-0000-000000000001')), 'company_approved',
  'an approved company queues an email for its recruiter');
select is(
  (select data ->> 'href' from pg_temp.sent('d1000000-0000-0000-0000-000000000001')), '/recruiter',
  '... with what the bell says');

insert into public.job_postings (id, company_id, status, title, employment_type, field, seniority, country, description)
select ('d2000000-0000-0000-0000-00000000000' || n)::uuid, c.id, 'published', 'Mailtest ' || n, 'full_time',
  'data_ai', 'entry', 'AE', repeat('Analyse data. ', 10)
from public.companies c, generate_series(1, 2) n where c.email_domain = 'mail-co.test';
insert into public.applications (id, posting_id, company_id, candidate_id, created_at)
select 'd3000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000001', c.id,
  'd1000000-0000-0000-0000-000000000002', '2026-11-03 02:00+00'
from public.companies c where c.email_domain = 'mail-co.test';
insert into public.applications (id, posting_id, company_id, candidate_id, created_at)
select 'd3000000-0000-0000-0000-000000000002', 'd2000000-0000-0000-0000-000000000001', c.id,
  'd1000000-0000-0000-0000-000000000003', '2026-11-03 04:00+00'
from public.companies c where c.email_domain = 'mail-co.test';
select is(
  (select count(*)::int from public.emails where kind not in ('company_approved')), 0,
  'a new applicant is not emailed one by one');

-- The daily summary: the 24 hours up to 09:00 in India (03:30 UTC).
select ok(public.emails_queue_digests('2026-11-03') >= 1, 'the daily summaries are queued');
select is(
  (select data #>> '{jobs,0,count}' from pg_temp.sent('d1000000-0000-0000-0000-000000000001')
   where kind = 'applicant_digest'), '1',
  'the recruiter hears about the applicant from before 09:00 India time only');
select is(
  (select data #>> '{jobs,0,title}' from pg_temp.sent('d1000000-0000-0000-0000-000000000001')
   where kind = 'applicant_digest'), 'Mailtest 1', '... by job, without names');
select is(public.emails_queue_digests('2026-11-03'), 0, 'running it twice adds nothing');
select is(
  (select count(*)::int from pg_temp.sent('d1000000-0000-0000-0000-000000000002')), 0,
  'candidates get no summary');

update public.applications set stage = 'shortlisted' where id = 'd3000000-0000-0000-0000-000000000002';
select public.emails_queue_digests('2026-11-04');
select is(
  (select count(*)::int from pg_temp.sent('d1000000-0000-0000-0000-000000000001')
   where dedupe_key like '%2026-11-04'), 0,
  'an applicant who was already sorted isn''t news');
select is(
  (select data ->> 'title' from pg_temp.sent('d1000000-0000-0000-0000-000000000003')),
  'You''re shortlisted for Mailtest 1', 'a new stage queues an email for the candidate');

-- Admins hear only when something waits.
update public.companies set status = 'approved' where status = 'pending';
update public.interviews set integrity_review = 'cleared', integrity_reviewed_at = now()
  where integrity = 'needs_review' and integrity_review is null;
select public.emails_queue_digests('2026-11-05');
select is(
  (select count(*)::int from pg_temp.sent('d1000000-0000-0000-0000-000000000004')
   where dedupe_key like '%2026-11-05'), 0, 'nothing to review, no email');
insert into public.interviews (id, candidate_id, kind, track, status, room_name, agent_key_hash, started_at, ended_at, integrity)
values ('d4000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002', 'verification',
  'behavioral', 'completed', 'mailtest', repeat('a', 64), now(), now(), 'needs_review');
select public.emails_queue_digests('2026-11-06');
select is(
  (select data from pg_temp.sent('d1000000-0000-0000-0000-000000000004')
   where dedupe_key like '%2026-11-06'), '{"companies": 0, "interviews": 1}'::jsonb,
  'an interview to review: admins get one email');

-- The candidate hears the decision (KL-54), without the note's text.
update public.interviews set integrity_review = 'upheld', integrity_review_note = 'A second person spoke.',
  integrity_reviewed_at = now() where id = 'd4000000-0000-0000-0000-000000000001';
select is(
  (select count(*)::int from public.notifications where kind = 'interview_reviewed'
   and user_id = 'd1000000-0000-0000-0000-000000000002'), 1, 'the candidate''s bell shows the review');
select is(
  (select count(*)::int from pg_temp.sent('d1000000-0000-0000-0000-000000000002')
   where kind = 'interview_reviewed' and data::text not like '%second person%'), 1,
  '... and the email doesn''t quote the note');

-- Turning emails off and on, with a record.
select is(public.email_preference_set('d1000000-0000-0000-0000-000000000003', 'application_updates', true, 'v1'),
  false, 'event emails are on from the start');
select is(public.email_preference_set('d1000000-0000-0000-0000-000000000003', 'application_updates', false, 'v1'),
  true, 'and can be turned off');
select is(public.email_preference_set('d1000000-0000-0000-0000-000000000002', 'job_alerts', false, 'v1'),
  true, 'job alerts can be turned off from an email');
select is((select job_alerts from public.candidates where user_id = 'd1000000-0000-0000-0000-000000000002'),
  false, '... which changes the candidate''s choice');
select is(public.email_preference_set('d1000000-0000-0000-0000-000000000001', 'newsletter', true, 'v1'),
  false, 'a recruiter has no newsletter to turn on');
select is(
  (select count(*)::int from public.consents where granted = false and user_id in
    ('d1000000-0000-0000-0000-000000000002', 'd1000000-0000-0000-0000-000000000003')), 2,
  'every change is logged');

-- Claiming: events first, with the address and what is turned off.
create temp table claimed as select * from public.emails_claim(100, 100);
select is((select turned_off from claimed where user_id = 'd1000000-0000-0000-0000-000000000003'),
  array['application_updates'], 'the sender sees what the person turned off');
select is((select confirmed from claimed where user_id = 'd1000000-0000-0000-0000-000000000003'), false,
  '... and that the address isn''t confirmed');
select is((select count(*)::int from public.emails_claim(100, 100)), 0, 'nothing is claimed twice');

-- The daily limit counts what is being sent and what was sent today.
insert into public.emails (user_id, kind, dedupe_key, created_at)
select 'd1000000-0000-0000-0000-000000000001', 'test', 'mailtest:' || n, now() + n * interval '1 second'
from generate_series(1, 5) n;
select is(
  (select count(*)::int from public.emails_claim(100, public.emails_used_today() + 2)), 2,
  'the daily limit holds the rest back');
select is(
  public.emails_start('test', null, 'mailtest:direct', '{}'::jsonb, public.emails_used_today()), null,
  'an email sent at once respects it too');

-- A sender that stopped half-way, and old news.
update public.emails set claimed_at = now() - interval '20 minutes' where status = 'sending';
update public.emails set created_at = now() - interval '4 days' where dedupe_key = 'mailtest:5';
select public.emails_claim(0, 100);
select is((select status from public.emails where dedupe_key = 'mailtest:1'), 'failed',
  'a test that was interrupted isn''t sent again');
select is((select status from public.emails where dedupe_key = 'mailtest:5'), 'skipped',
  'an email that waited 4 days isn''t sent');
select ok((select count(*) from public.emails where kind = 'application_status' and status = 'queued') >= 1,
  'an interrupted event goes back in the queue');

-- Nobody but the API reads any of it.
set local role authenticated;
set local request.jwt.claims = '{"sub": "d1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select throws_ok('select * from public.emails', '42501', null, 'signed-in users can''t read the log');
reset role;

select * from finish();
rollback;

-- Run with: pnpm db:test
-- Job interviews (roadmap 5.7): practice for any job in the feed, and the
-- interview an affiliated job asks for before applying.
begin;
select plan(14);

-- Synthetic users only (policy PRIV-01).
insert into auth.users (id, email, raw_user_meta_data) values
  ('d0000000-0000-0000-0000-000000000001', 'rhea@jobint-co.test', '{"role": "recruiter"}'),
  ('d0000000-0000-0000-0000-000000000002', 'kai@example.test', '{"full_name": "Kai Candidate"}'),
  ('d0000000-0000-0000-0000-000000000003', 'lea@example.test', '{"full_name": "Lea Candidate"}');
select public.company_create('d0000000-0000-0000-0000-000000000001', 'Jobint Co', 'https://jobint-co.test',
  'jobint-co.test', 'jobint-co.test', true, 'AE', null);
update public.companies set status = 'approved', is_affiliated = true where email_domain = 'jobint-co.test';

-- An affiliated job that asks for a Lynx interview, and one that doesn't.
insert into public.job_postings (id, company_id, status, title, employment_type, field, seniority, country,
  description, require_interview)
select v.id, c.id, 'published', v.title, 'full_time', 'data_ai', 'entry', 'AE', repeat('Analyse data. ', 10), v.req
from public.companies c,
  (values ('d1000000-0000-0000-0000-000000000001'::uuid, 'Jobint Analyst', true),
          ('d1000000-0000-0000-0000-000000000002'::uuid, 'Jobint Engineer', false)) v (id, title, req)
where c.email_domain = 'jobint-co.test';
insert into public.cvs (id, user_id, storage_path, file_name, media_type, status) values
  ('d2000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000002',
   'd0000000-0000-0000-0000-000000000002/cv.pdf', 'cv.pdf', 'application/pdf', 'parsed');
insert into public.cv_versions (id, cv_id, user_id, version, source, data) values
  ('d3000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000001',
   'd0000000-0000-0000-0000-000000000002', 1, 'parsed', '{"basics": {}}');

create function pg_temp.job(posting text) returns uuid language sql as $$
  select job_id from public.job_postings where id = posting::uuid
$$;
create function pg_temp.start(who text, kind text, job uuid, room text) returns uuid language sql as $$
  select public.interview_create(who::uuid, kind, 'job', room, repeat('a', 64), true, true, job)
$$;
create function pg_temp.apply(who text, posting text) returns uuid language sql as $$
  select public.application_create(who::uuid, posting::uuid, 'd3000000-0000-0000-0000-000000000001', array[]::text[], null)
$$;

-- Practice for any job in the feed, kept private, with the job's title and company.
select lives_ok($$select pg_temp.start('d0000000-0000-0000-0000-000000000003', 'practice',
  pg_temp.job('d1000000-0000-0000-0000-000000000002'), 'jp1')$$, 'a candidate practises for a job');
select is(
  (select (job_title, job_company, share_results, posting_id is null)::text from public.interviews where room_name = 'jp1'),
  '("Jobint Engineer","Jobint Co",f,t)', 'a job practice is private and names its job');
select throws_ok($$select public.interview_create('d0000000-0000-0000-0000-000000000003', 'practice', 'job',
  'jp2', repeat('a', 64), false, false, gen_random_uuid())$$,
  'P0001', 'job_not_found', 'the job must be in the feed');
select throws_ok($$select public.interview_create('d0000000-0000-0000-0000-000000000003', 'verification', 'job',
  'jv1', repeat('a', 64), true, false, pg_temp.job('d1000000-0000-0000-0000-000000000001'))$$,
  'P0001', 'not_available', 'verification interviews aren''t about a job');

-- The interview a job asks for: only when it asks, and needed before applying.
select throws_ok($$select pg_temp.start('d0000000-0000-0000-0000-000000000002', 'job',
  pg_temp.job('d1000000-0000-0000-0000-000000000002'), 'jj0')$$,
  'P0001', 'not_available', 'only jobs that ask for one have a job interview');
select throws_ok($$select pg_temp.apply('d0000000-0000-0000-0000-000000000002', 'd1000000-0000-0000-0000-000000000001')$$,
  'P0001', 'interview_required', 'applying needs the interview first');
select pg_temp.start('d0000000-0000-0000-0000-000000000002', 'job', pg_temp.job('d1000000-0000-0000-0000-000000000001'), 'jj1');
select is(
  (select (kind, posting_id, share_results)::text from public.interviews where room_name = 'jj1'),
  '(job,d1000000-0000-0000-0000-000000000001,f)', 'a job interview belongs to the posting and isn''t shared on its own');

-- A try that failed on our side doesn't count; one that started and ended does.
update public.interviews set status = 'failed', started_at = now(), ended_at = now() where room_name = 'jj1';
select throws_ok($$select pg_temp.apply('d0000000-0000-0000-0000-000000000002', 'd1000000-0000-0000-0000-000000000001')$$,
  'P0001', 'interview_required', 'a failed interview doesn''t open the application');
select lives_ok($$select pg_temp.start('d0000000-0000-0000-0000-000000000002', 'job',
  pg_temp.job('d1000000-0000-0000-0000-000000000001'), 'jj2')$$, 'a failed try can be taken again');
update public.interviews set status = 'completed', started_at = now(), ended_at = now() where room_name = 'jj2';
select throws_ok($$select pg_temp.start('d0000000-0000-0000-0000-000000000002', 'job',
  pg_temp.job('d1000000-0000-0000-0000-000000000001'), 'jj3')$$,
  'P0001', 'job_interview_taken', 'one try per job');
select lives_ok($$select pg_temp.apply('d0000000-0000-0000-0000-000000000002', 'd1000000-0000-0000-0000-000000000001')$$,
  'the taken interview opens the application');
select is(
  (select a.interview_id = i.id from public.applications a, public.interviews i
   where a.candidate_id = 'd0000000-0000-0000-0000-000000000002' and i.room_name = 'jj2'),
  true, 'the interview goes with the application');
select throws_ok($$select pg_temp.start('d0000000-0000-0000-0000-000000000002', 'job',
  pg_temp.job('d1000000-0000-0000-0000-000000000001'), 'jj4')$$,
  'P0001', 'already_applied', 'no job interview after applying');

-- Jobs that don't ask for one still take applications without it.
select lives_ok($$select pg_temp.apply('d0000000-0000-0000-0000-000000000002', 'd1000000-0000-0000-0000-000000000002')$$,
  'applying to a job without an interview works as before');

select * from finish();
rollback;

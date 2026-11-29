-- Run with: pnpm db:test
begin;
select plan(17);

-- Synthetic users only (policy PRIV-01).
insert into auth.users (id, email, raw_user_meta_data) values
  ('e0000000-0000-0000-0000-000000000001', 'ada@apply-co.test', '{"role": "recruiter", "full_name": "Ada Recruiter"}'),
  ('e0000000-0000-0000-0000-000000000002', 'bo@apply-co.test', '{"role": "recruiter", "full_name": "Bo Recruiter"}'),
  ('e0000000-0000-0000-0000-000000000003', 'nia@example.test', '{"full_name": "Nia Candidate"}'),
  ('e0000000-0000-0000-0000-000000000004', 'oli@example.test', '{"full_name": "Oli Candidate"}'),
  ('e0000000-0000-0000-0000-000000000005', 'cy@other-apply.test', '{"role": "recruiter"}');
select public.company_create('e0000000-0000-0000-0000-000000000001', 'Apply Co', 'https://apply-co.test',
  'apply-co.test', 'apply-co.test', true, 'AE', null);
insert into public.company_invites (company_id, email, token_hash)
  select id, 'bo@apply-co.test', repeat('c', 64) from public.companies where email_domain = 'apply-co.test';
select public.company_invite_accept('e0000000-0000-0000-0000-000000000002', 'bo@apply-co.test', repeat('c', 64));

select is(
  (select title from public.notifications where user_id = 'e0000000-0000-0000-0000-000000000001'),
  'Bo Recruiter joined your company on Hyperlynx', 'admins hear when a colleague joins');

update public.companies set status = 'approved', is_affiliated = true where email_domain = 'apply-co.test';
select is(
  (select count(*)::int from public.notifications where kind = 'company_approved'
     and user_id in ('e0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000002')),
  2, 'every recruiter hears the company was approved');

insert into public.job_postings (id, company_id, status, title, employment_type, field, seniority, country,
  description, screening_questions)
select 'e1000000-0000-0000-0000-000000000001', id, 'published', 'Applytest Analyst', 'full_time', 'data_ai',
  'entry', 'AE', repeat('Analyse data. ', 10), '["Can you start in January?"]'::jsonb
from public.companies where email_domain = 'apply-co.test';
insert into public.cvs (id, user_id, storage_path, file_name, media_type, status) values
  ('e2000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000003',
   'e0000000-0000-0000-0000-000000000003/cv.pdf', 'cv.pdf', 'application/pdf', 'parsed'),
  ('e2000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000004',
   'e0000000-0000-0000-0000-000000000004/cv.pdf', 'cv.pdf', 'application/pdf', 'parsed');
insert into public.cv_versions (id, cv_id, user_id, version, source, data) values
  ('e3000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000001',
   'e0000000-0000-0000-0000-000000000003', 1, 'parsed', '{"basics": {}}'),
  ('e3000000-0000-0000-0000-000000000002', 'e2000000-0000-0000-0000-000000000002',
   'e0000000-0000-0000-0000-000000000004', 1, 'parsed', '{"basics": {}}');

-- Applying checks the CV, the answers and the candidate.
select throws_ok(
  $$select public.application_create('e0000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001',
    'e3000000-0000-0000-0000-000000000002', array['Yes'], null)$$,
  'P0001', 'cv_not_yours', 'only your own CV');
select throws_ok(
  $$select public.application_create('e0000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001',
    'e3000000-0000-0000-0000-000000000001', array[]::text[], null)$$,
  'P0001', 'answers_mismatch', 'every screening question needs an answer');
select throws_ok(
  $$select public.application_create('e0000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001',
    'e3000000-0000-0000-0000-000000000001', array['Yes'], null)$$,
  'P0001', 'not_a_candidate', 'recruiters can''t apply');
select lives_ok(
  $$select public.application_create('e0000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001',
    'e3000000-0000-0000-0000-000000000001', array[' Yes, from 5 January. '], 'I''d love this role.')$$,
  'a candidate applies');
select is(
  (select answers from public.applications where candidate_id = 'e0000000-0000-0000-0000-000000000003'),
  '[{"question": "Can you start in January?", "answer": "Yes, from 5 January."}]'::jsonb,
  'answers are stored with their questions');
select throws_ok(
  $$select public.application_create('e0000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001',
    'e3000000-0000-0000-0000-000000000001', array['Again'], null)$$,
  'P0001', 'already_applied', 'one application per job');
select is(
  (select count(*)::int from public.notifications where kind = 'new_application'
     and user_id in ('e0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000002')),
  2,
  'every recruiter of the company hears about a new applicant');

-- Row-level security.
set local role authenticated;
set local request.jwt.claims = '{"sub": "e0000000-0000-0000-0000-000000000004", "role": "authenticated"}';
select is((select count(*)::int from public.applications), 0, 'candidates see only their own applications');
set local request.jwt.claims = '{"sub": "e0000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from public.applications), 1, 'the company sees its applicants');
select is((select count(*)::int from public.application_events), 1, '... and their history');
set local request.jwt.claims = '{"sub": "e0000000-0000-0000-0000-000000000005", "role": "authenticated"}';
select is((select count(*)::int from public.applications), 0, 'other recruiters see nothing');
set local request.jwt.claims = '{"sub": "e0000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select throws_ok(
  $$update public.applications set stage = 'hired'$$, '42501', null,
  'candidates can''t change their stage');
update public.notifications set read_at = now();
select is(
  (select count(*)::int from public.notifications where read_at is not null), 0,
  'the candidate has no notifications yet, and others'' aren''t touched');
reset role;

-- A stage change notifies the candidate.
update public.applications set stage = 'shortlisted' where candidate_id = 'e0000000-0000-0000-0000-000000000003';
select is(
  (select title from public.notifications where user_id = 'e0000000-0000-0000-0000-000000000003'),
  'You''re shortlisted for Applytest Analyst', 'the candidate hears about the new stage');

-- Withdrawing the company's approval hides applicants from it.
update public.companies set status = 'rejected' where email_domain = 'apply-co.test';
set local role authenticated;
set local request.jwt.claims = '{"sub": "e0000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select is((select count(*)::int from public.applications), 0, 'a company that isn''t approved sees no applicants');
reset role;

select * from finish();
rollback;

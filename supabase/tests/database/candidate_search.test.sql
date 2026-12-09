-- Run with: pnpm db:test
begin;
select plan(17);

-- Synthetic users only (policy PRIV-01).
insert into auth.users (id, email, raw_user_meta_data) values
  ('eeeeeeee-0000-0000-0000-000000000001', 'search-1@example.test', '{}'),
  ('eeeeeeee-0000-0000-0000-000000000002', 'search-2@example.test', '{}');

set local role authenticated;
set local request.jwt.claims = '{"sub": "eeeeeeee-0000-0000-0000-000000000001", "role": "authenticated"}';
insert into public.candidates (target_roles, countries, visible_to_recruiters)
  values ('{Data Analyst}', '{NL}', true);
reset role;
select is((select count(*)::int from public.candidate_search
           where user_id = 'eeeeeeee-0000-0000-0000-000000000001'), 0,
  'nobody is indexed before onboarding');

update public.candidates set onboarded_at = now()
  where user_id = 'eeeeeeee-0000-0000-0000-000000000001';
select isnt((select requested_at from public.candidate_search
             where user_id = 'eeeeeeee-0000-0000-0000-000000000001'), null,
  'finishing onboarding as a visible candidate asks for indexing');

update public.candidate_search set requested_at = null where user_id = 'eeeeeeee-0000-0000-0000-000000000001';
update public.candidates set phone = '+31600000000', job_alerts = true
  where user_id = 'eeeeeeee-0000-0000-0000-000000000001';
select is((select requested_at from public.candidate_search where user_id = 'eeeeeeee-0000-0000-0000-000000000001'), null,
  'changes that search doesn''t use ask for nothing');
update public.candidates set target_roles = '{Data Analyst,BI Analyst}'
  where user_id = 'eeeeeeee-0000-0000-0000-000000000001';
select isnt((select requested_at from public.candidate_search where user_id = 'eeeeeeee-0000-0000-0000-000000000001'), null,
  'changing target roles asks for a rebuild');

-- A CV: adding a version asks for a rebuild.
insert into public.cvs (id, user_id, storage_path, file_name, media_type, status) values
  ('e1000000-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001',
   'eeeeeeee-0000-0000-0000-000000000001/cv.pdf', 'cv.pdf', 'application/pdf', 'parsed');
update public.candidate_search set requested_at = null where user_id = 'eeeeeeee-0000-0000-0000-000000000001';
insert into public.cv_versions (id, cv_id, user_id, version, source, data) values
  ('e2000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001',
   'eeeeeeee-0000-0000-0000-000000000001', 1, 'parsed', '{"skills": []}');
select isnt((select requested_at from public.candidate_search where user_id = 'eeeeeeee-0000-0000-0000-000000000001'), null,
  'a new CV version asks for a rebuild');

-- The indexer (database owner) lists the candidate.
select throws_ok(
  $$ update public.candidate_search set listed = true where user_id = 'eeeeeeee-0000-0000-0000-000000000001' $$, '23514', null,
  'a candidate is listed only with an embedding and a CV');
update public.candidate_search set
  listed = true, cv_version_id = 'e2000000-0000-0000-0000-000000000001',
  skills = '{sql,python}', document = 'Target roles: Data Analyst',
  embedding = array_fill(0.1, array[768])::extensions.halfvec,
  requested_at = null, indexed_at = now()
  where user_id = 'eeeeeeee-0000-0000-0000-000000000001';

set local role authenticated;
set local request.jwt.claims = '{"sub": "eeeeeeee-0000-0000-0000-000000000001", "role": "authenticated"}';
select is((select listed from public.candidate_search), true,
  'candidates see whether they are listed');
select throws_ok($$ select skills from public.candidate_search $$, '42501', null,
  'but not the indexed fields');
select throws_ok($$ select embedding from public.candidate_search $$, '42501', null,
  'or the embedding');
select throws_ok(
  $$ update public.candidate_search set listed = false $$, '42501', null,
  'and they cannot change the index');
set local request.jwt.claims = '{"sub": "eeeeeeee-0000-0000-0000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from public.candidate_search), 0,
  'nobody sees another person''s status');
reset role;

-- Deleting the CV the index was built from unlists at once.
delete from public.cvs where id = 'e1000000-0000-0000-0000-000000000001';
select ok((select not listed and embedding is null and skills = '{}' and document is null
                  and requested_at is not null
           from public.candidate_search where user_id = 'eeeeeeee-0000-0000-0000-000000000001'),
  'deleting the indexed CV unlists the candidate and clears what came from it');

-- Opting out removes the row; opting back in asks again.
update public.candidates set visible_to_recruiters = false
  where user_id = 'eeeeeeee-0000-0000-0000-000000000001';
select is((select count(*)::int from public.candidate_search where user_id = 'eeeeeeee-0000-0000-0000-000000000001'), 0,
  'turning visibility off removes the candidate from the index');
update public.candidates set visible_to_recruiters = true
  where user_id = 'eeeeeeee-0000-0000-0000-000000000001';
select isnt((select requested_at from public.candidate_search where user_id = 'eeeeeeee-0000-0000-0000-000000000001'), null,
  'turning it back on asks for indexing again');

select is((select count(*)::int from public.candidate_search
           where user_id = 'eeeeeeee-0000-0000-0000-000000000002'), 0,
  'a candidate who never opted in is never indexed');

-- Deleting the account of a listed candidate with two CV versions removes
-- everything (the CV trigger must not trip over the candidate row going first).
insert into auth.users (id, email, raw_user_meta_data) values
  ('eeeeeeee-0000-0000-0000-000000000003', 'search-3@example.test', '{}');
insert into public.candidates (user_id, target_roles, countries, visible_to_recruiters, onboarded_at)
  values ('eeeeeeee-0000-0000-0000-000000000003', '{Nurse}', '{DE}', true, now());
insert into public.cvs (id, user_id, storage_path, file_name, media_type, status) values
  ('e1000000-0000-0000-0000-000000000003', 'eeeeeeee-0000-0000-0000-000000000003',
   'eeeeeeee-0000-0000-0000-000000000003/cv.pdf', 'cv.pdf', 'application/pdf', 'parsed');
insert into public.cv_versions (id, cv_id, user_id, version, source, data) values
  ('e2000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000003',
   'eeeeeeee-0000-0000-0000-000000000003', 1, 'parsed', '{}'),
  ('e2000000-0000-0000-0000-000000000004', 'e1000000-0000-0000-0000-000000000003',
   'eeeeeeee-0000-0000-0000-000000000003', 2, 'candidate_edit', '{}');
update public.candidate_search set
  listed = true, cv_version_id = 'e2000000-0000-0000-0000-000000000004',
  embedding = array_fill(0.1, array[768])::extensions.halfvec, requested_at = null
  where user_id = 'eeeeeeee-0000-0000-0000-000000000003';
select lives_ok(
  $$ delete from auth.users where id = 'eeeeeeee-0000-0000-0000-000000000003' $$,
  'a listed candidate with CV versions can delete their account');
select is((select count(*)::int from public.candidate_search
           where user_id = 'eeeeeeee-0000-0000-0000-000000000003'), 0,
  'and they leave the index with it');

select * from finish();
rollback;

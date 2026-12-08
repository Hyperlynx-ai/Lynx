-- Run with: pnpm db:test
begin;
select plan(20);

-- Synthetic users only (policy PRIV-01).
insert into auth.users (id, email, raw_user_meta_data) values
  ('d0000000-0000-0000-0000-000000000001', 'rae@search-co.test', '{"role": "recruiter", "full_name": "Rae Recruiter"}'),
  ('d0000000-0000-0000-0000-000000000002', 'nia@example.test', '{"full_name": "Nia van der Berg"}'),
  ('d0000000-0000-0000-0000-000000000003', 'oli@example.test', '{"full_name": "Oli"}'),
  ('d0000000-0000-0000-0000-000000000004', 'pat@example.test', '{"full_name": "Pat Hidden"}'),
  ('d0000000-0000-0000-0000-000000000005', 'sam@pending-co.test', '{"role": "recruiter"}');
select public.company_create('d0000000-0000-0000-0000-000000000001', 'Search Co', 'https://search-co.test',
  'search-co.test', 'search-co.test', true, 'NL', null);
select public.company_create('d0000000-0000-0000-0000-000000000005', 'Pending Co', 'https://pending-co.test',
  'pending-co.test', 'pending-co.test', true, 'NL', null);
update public.companies set status = 'approved' where email_domain = 'search-co.test';

-- Only this test's candidates are listed (the transaction is rolled back).
update public.candidate_search set listed = false;

-- Three visible candidates, listed in the index (embeddings written as the indexer would).
insert into public.candidates (user_id, target_roles, countries, experience_level, visible_to_recruiters, onboarded_at)
values
  ('d0000000-0000-0000-0000-000000000002', '{Data Analyst}', '{NL,AE}', 'mid', true, now()),
  ('d0000000-0000-0000-0000-000000000003', '{Nurse}', '{DE}', 'senior', true, now()),
  ('d0000000-0000-0000-0000-000000000004', '{Data Engineer}', '{NL}', 'junior', true, now());
update public.candidate_search s set listed = true, cv_version_id = gen_random_uuid(),
  headline = x.headline, skills = x.skills, years_experience = x.years, document = x.doc,
  embedding = x.e::extensions.halfvec, requested_at = null, indexed_at = now()
from (values
  ('d0000000-0000-0000-0000-000000000002'::uuid, 'Data analyst', '{sql,python}'::text[], 4.5,
   'Target roles: Data Analyst. Skills: sql, python. Builds dashboards.',
   array_fill(0.1, array[768])),
  ('d0000000-0000-0000-0000-000000000003'::uuid, 'ICU nurse', '{patient care}'::text[], 9.0,
   'Target roles: Nurse. Intensive care.',
   array_fill(0.1, array[384]) || array_fill(-0.1, array[384])),
  ('d0000000-0000-0000-0000-000000000004'::uuid, 'Data engineer', '{sql,spark}'::text[], 1.5,
   'Target roles: Data Engineer. Skills: sql, spark. Pipelines.',
   array_fill(0.1, array[700]) || array_fill(-0.1, array[68]))
) as x (id, headline, skills, years, doc, e)
where s.user_id = x.id;

-- Nia shares a verification interview that gives the badge.
insert into public.interviews (candidate_id, kind, track, status, room_name, agent_key_hash,
  share_results, started_at, ended_at, score_status, score, scorecard, scored_at)
values ('d0000000-0000-0000-0000-000000000002', 'verification', 'behavioral', 'completed',
  'search-v1', repeat('a', 64), true, now() - interval '1 hour', now(), 'done', 82, '{}', now());

create function pg_temp.run(
  recruiter text, company text, keywords text, embedding real[],
  countries text[] default null, min_years numeric default null, skills text[] default null,
  verified boolean default false
) returns uuid language sql as $$
  select public.candidate_search_run(recruiter::uuid,
    (select id from public.companies where email_domain = company), null, 'data people', '{}', '{}',
    md5(random()::text), embedding::extensions.halfvec, keywords, countries, null, min_years,
    skills, verified, null, 50)
$$;
create function pg_temp.names(search uuid) returns text[] language sql as $$
  select array_agg(short_name order by rank)
  from public.candidate_search_page(search, 'd0000000-0000-0000-0000-000000000001')
$$;

-- Ranked by meaning: the closest document first, the badge read live.
select pg_temp.run('d0000000-0000-0000-0000-000000000001', 'search-co.test', null,
  array_fill(0.1, array[768])::real[]) as s1 \gset
select is(pg_temp.names(:'s1'), array['Nia B.', 'Pat H.', 'Oli'],
  'results come by similarity, with first name and initial only');
select is((select results from public.candidate_searches where id = :'s1'), 3, 'the count is kept');
select is((select verified from public.candidate_search_page(:'s1', 'd0000000-0000-0000-0000-000000000001')
           where short_name = 'Nia B.'), true, 'a shared verification interview of 70+ gives the badge');
select is((select score from public.candidate_search_page(:'s1', 'd0000000-0000-0000-0000-000000000001')
           where short_name = 'Nia B.'), 82, 'and its score');
select is((select count(*)::int from public.candidate_search_page(:'s1', 'd0000000-0000-0000-0000-000000000003')),
  0, 'nobody else reads a recruiter''s search');

-- Filters.
select is(pg_temp.names(pg_temp.run('d0000000-0000-0000-0000-000000000001', 'search-co.test', null,
  array_fill(0.1, array[768])::real[], countries => '{NL}')), array['Nia B.', 'Pat H.'],
  'countries: candidates who want to work there');
select is(pg_temp.names(pg_temp.run('d0000000-0000-0000-0000-000000000001', 'search-co.test', null,
  array_fill(0.1, array[768])::real[], min_years => 3)), array['Nia B.', 'Oli'], 'years at least');
select is(pg_temp.names(pg_temp.run('d0000000-0000-0000-0000-000000000001', 'search-co.test', null,
  array_fill(0.1, array[768])::real[], skills => '{sql,spark}')), array['Pat H.'], 'every skill asked for');
select is(pg_temp.names(pg_temp.run('d0000000-0000-0000-0000-000000000001', 'search-co.test', null,
  array_fill(0.1, array[768])::real[], verified => true)), array['Nia B.'], 'Lynx Verified only');

-- Without an embedding: keywords (any of the words), then the filters alone.
select is(pg_temp.names(pg_temp.run('d0000000-0000-0000-0000-000000000001', 'search-co.test',
  'pipelines or spark', null)), array['Pat H.'], 'keywords rank when Lynx''s search is unavailable');
select is(pg_temp.names(pg_temp.run('d0000000-0000-0000-0000-000000000001', 'search-co.test', null, null)),
  array['Nia B.', 'Oli', 'Pat H.'], 'filters alone: verified first, then experience');

-- Only approved companies search.
select throws_ok($$ select pg_temp.run('d0000000-0000-0000-0000-000000000005', 'pending-co.test', null, null) $$,
  '42501', 'company_not_approved', 'a pending company cannot search');

-- Everything is read live: opting out, or an upheld review, shows at once.
update public.candidates set visible_to_recruiters = false where user_id = 'd0000000-0000-0000-0000-000000000004';
select is(pg_temp.names(:'s1'), array['Nia B.', 'Oli'], 'a candidate who opts out leaves stored searches');
update public.interviews set integrity = 'needs_review', integrity_review = 'upheld',
  integrity_review_note = 'Someone else answered.', integrity_reviewed_at = now()
  where room_name = 'search-v1';
select is((select verified from public.candidate_search_page(:'s1', 'd0000000-0000-0000-0000-000000000001')
           where short_name = 'Nia B.'), false, 'upheld flags take the badge and the score away');

-- Re-ranking: claimed once, saved with reasons.
select is(public.candidate_search_claim_rerank(:'s1', 'd0000000-0000-0000-0000-000000000001', now() - interval '2 minutes'),
  true, 'the first claim wins');
select is(public.candidate_search_claim_rerank(:'s1', 'd0000000-0000-0000-0000-000000000001', now() - interval '2 minutes'),
  false, 'a second claim while it runs does not');
select is((select count(*)::int from public.candidate_search_documents(:'s1', 'd0000000-0000-0000-0000-000000000001', 20)
           where document is not null), 2, 'the re-ranker gets the visible candidates'' documents');
select public.candidate_search_save_rerank(:'s1', jsonb_build_array(
  jsonb_build_object('candidate_id', 'd0000000-0000-0000-0000-000000000003', 'rank', 1, 'fit', 90,
                     'reason', 'Nine years of intensive care.'),
  jsonb_build_object('candidate_id', 'd0000000-0000-0000-0000-000000000002', 'rank', 2, 'fit', 40,
                     'reason', 'Analyst, not clinical.')), null);
select is(pg_temp.names(:'s1'), array['Oli', 'Nia B.'], 'Lynx''s order replaces the first one');

-- Recruiters and candidates never reach any of it directly.
set local role authenticated;
set local request.jwt.claims = '{"sub": "d0000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select throws_ok($$ select count(*) from public.candidate_searches $$, '42501', null,
  'the searches table is closed');
select throws_ok($$ select * from public.candidate_search_page(gen_random_uuid(), 'd0000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'and so are the functions');
reset role;

select * from finish();
rollback;

-- Run with: pnpm db:test
begin;
select plan(22);

-- Synthetic users only (policy PRIV-01).
insert into auth.users (id, email, raw_user_meta_data) values
  ('f0000000-0000-0000-0000-000000000001', 'iris@example.test', '{}'),
  ('f0000000-0000-0000-0000-000000000002', 'otto@example.test', '{}'),
  ('f0000000-0000-0000-0000-000000000003', 'rex@recruit-co.test', '{"role": "recruiter"}');

create function pg_temp.start(who text, kind text, room text) returns uuid language sql as $$
  select public.interview_create(who::uuid, kind, 'behavioral', room, repeat('a', 64), true, true)
$$;
create function pg_temp.finish(room text) returns void language sql as $$
  update public.interviews set status = 'completed', started_at = now(), ended_at = now()
  where room_name = room
$$;

-- Practice: never shared, at most 3 a day, one at a time.
select lives_ok($$select pg_temp.start('f0000000-0000-0000-0000-000000000001', 'practice', 'p1')$$,
  'a candidate starts a practice interview');
select is(
  (select share_results or share_recording from public.interviews where room_name = 'p1'), false,
  'practice interviews are never shared');
select throws_ok($$select pg_temp.start('f0000000-0000-0000-0000-000000000001', 'practice', 'p2')$$,
  'P0001', 'interview_in_progress', 'one interview at a time');
select pg_temp.finish('p1');
select pg_temp.start('f0000000-0000-0000-0000-000000000001', 'practice', 'p2');
select pg_temp.finish('p2');
select pg_temp.start('f0000000-0000-0000-0000-000000000001', 'practice', 'p3');
select pg_temp.finish('p3');
select throws_ok($$select pg_temp.start('f0000000-0000-0000-0000-000000000001', 'practice', 'p4')$$,
  'P0001', 'practice_limit', 'at most 3 practice interviews a day');

-- A start that never began is abandoned after 20 minutes and frees the slot.
select pg_temp.start('f0000000-0000-0000-0000-000000000002', 'practice', 'o1');
update public.interviews set created_at = now() - interval '21 minutes' where room_name = 'o1';
select lives_ok($$select pg_temp.start('f0000000-0000-0000-0000-000000000002', 'practice', 'o2')$$,
  'an interview that never started stops blocking after 20 minutes');
select is((select status from public.interviews where room_name = 'o1'), 'abandoned',
  '... and is marked abandoned');
select pg_temp.finish('o2');

-- Verification: shared by default, once every 30 days once it has started.
select pg_temp.start('f0000000-0000-0000-0000-000000000002', 'verification', 'v1');
select is((select share_results from public.interviews where room_name = 'v1'), true,
  'verification results can be shared');
update public.interviews set status = 'no_show', ended_at = now() where room_name = 'v1';
select lives_ok($$select pg_temp.start('f0000000-0000-0000-0000-000000000002', 'verification', 'v2')$$,
  'a verification that never started doesn''t count');
select pg_temp.finish('v2');
select throws_ok($$select pg_temp.start('f0000000-0000-0000-0000-000000000002', 'verification', 'v3')$$,
  'P0001', 'verification_wait', 'one verification interview every 30 days');

-- Only candidates; a job interview needs its job (5.7, job_interviews.test.sql).
select throws_ok($$select pg_temp.start('f0000000-0000-0000-0000-000000000003', 'practice', 'r1')$$,
  'P0001', 'not_a_candidate', 'recruiters can''t start interviews');
select throws_ok($$select pg_temp.start('f0000000-0000-0000-0000-000000000002', 'job', 'j1')$$,
  'P0001', 'not_available', 'a job interview needs its job');

-- Row-level security: own interviews only, and never the agent key's hash.
set local role authenticated;
set local request.jwt.claims = '{"sub": "f0000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select is((select count(*)::int from public.interviews), 3, 'candidates read their own interviews');
select throws_ok($$select agent_key_hash from public.interviews$$, '42501', null,
  'the agent key''s hash is not readable');
-- Recordings (5.5): the state is readable, the storage path is not.
select lives_ok($$select recording_status, recording_saved_at from public.interviews$$,
  'candidates see their recording''s state');
select throws_ok($$select recording_path from public.interviews$$, '42501', null,
  'the recording''s storage path is not readable');
-- Proctoring (5.6): the summary is readable; the flags and the review note go through apps/api.
select lives_ok($$select integrity, integrity_review from public.interviews$$,
  'candidates see their integrity summary');
select throws_ok($$select integrity_review_note from public.interviews$$, '42501', null,
  'the review note is served by apps/api');
select throws_ok($$select * from public.interview_proctoring_events$$, '42501', null,
  'flagged moments are server-only');
reset role;
select throws_ok(
  $$update public.interviews set recording_status = 'ready' where room_name = 'v2'$$,
  '23514', null, 'a saved recording needs its path and time');
select throws_ok(
  $$update public.interviews set integrity_review = 'upheld', integrity_reviewed_at = now()
    where room_name = 'v2'$$,
  '23514', null, 'an upheld flag needs a note for the candidate');
select throws_ok(
  $$insert into public.interview_proctoring_events (interview_id, kind, at_s, duration_s)
    select id, 'sneezed', 10, 2 from public.interviews where room_name = 'v2'$$,
  '23514', null, 'only known flags');
select lives_ok(
  $$insert into public.interview_proctoring_events (interview_id, kind, at_s, duration_s)
    select id, 'phone', 95, 4 from public.interviews where room_name = 'v2'$$,
  'a flagged moment is stored');

select * from finish();
rollback;

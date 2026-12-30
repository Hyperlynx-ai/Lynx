-- Run with: pnpm db:test
begin;
select plan(18);

-- Whatever the local database already holds stays out of the way (rolled back).
delete from public.emails;
update public.candidates set job_alerts = false where job_alerts;

-- Synthetic users only (policy PRIV-01).
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('e1000000-0000-0000-0000-000000000001', 'nia@example.test', now(), '{"full_name": "Nia Candidate"}'),
  ('e1000000-0000-0000-0000-000000000002', 'oli@example.test', now(), '{"full_name": "Oli Candidate"}'),
  ('e1000000-0000-0000-0000-000000000003', 'una@example.test', null, '{"full_name": "Una Candidate"}');
insert into public.candidates (user_id, job_alerts, onboarded_at) values
  ('e1000000-0000-0000-0000-000000000001', true, now()),
  ('e1000000-0000-0000-0000-000000000002', false, now()),
  ('e1000000-0000-0000-0000-000000000003', true, now());

insert into public.job_sources (id, name, kind) values ('alerttest', 'Alert test', 'api');
insert into public.jobs (id, source_id, external_id, url, title, company, country, city, dedupe_key, deadline)
select ('e2000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'alerttest', n::text,
  'https://jobs.example/' || n, 'Alert job ' || n, 'Example Co', 'AE', 'Dubai', 'alerttest' || n,
  case when n = 2 then date '2026-11-01' end
from generate_series(1, 25) n;
insert into public.job_matches (user_id, job_id, rank, score, label, reason)
select u.id, j.id, j.external_id::int, 0.9 - j.external_id::int * 0.01,
  case when j.external_id = '3' then 'partial' else 'strong' end, 'Fits your profile.'
from public.jobs j, auth.users u
where j.source_id = 'alerttest' and u.id::text like 'e1000000-%';

-- The person's own days: every second one.
create function pg_temp.alert_day(p_user uuid, p_from date) returns date language sql as $$
  select p_from + case when ((p_from - date '2026-01-01') & 1) = (hashtext(p_user::text) & 1) then 0 else 1 end
$$;
create temp table d as
  select pg_temp.alert_day('e1000000-0000-0000-0000-000000000001', '2026-11-10') as day;
create function pg_temp.titles() returns text language sql as $$
  select string_agg(item ->> 'title', ', ' order by n)
  from public.emails, jsonb_array_elements(data -> 'jobs') with ordinality as t (item, n)
  where user_id = 'e1000000-0000-0000-0000-000000000001' and status = 'queued'
$$;

insert into public.job_saves (user_id, job_id, state) values
  ('e1000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000004', 'hidden'),
  ('e1000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000005', 'saved');
update public.jobs set status = 'expired', expired_at = now() where id = 'e2000000-0000-0000-0000-000000000006';

select is(public.emails_queue_job_alerts((select day + 1 from d)), 0, 'the day between has no alert');
select is(public.emails_queue_job_alerts((select day from d)), 1, 'one alert on the person''s day');
select is((select kind from public.emails), 'job_alert', '... for the one who asked and confirmed');
select is(pg_temp.titles(), 'Alert job 1, Alert job 7, Alert job 8, Alert job 9, Alert job 10',
  'the best 5, without closed, weak, hidden, saved and expired ones');
select is(
  (select data #>> '{jobs,0,reason}' from public.emails), 'Fits your profile.', '... with Lynx''s reason');
select is(public.emails_queue_job_alerts((select day from d)), 0, 'running it twice adds nothing');

-- Sending notes the jobs; a skipped email doesn't.
select is((select count(*)::int from public.emailed_jobs), 0, 'waiting isn''t sent');
update public.emails set status = 'skipped', reason = 'not_allowed', data = '{}'::jsonb;
select is((select count(*)::int from public.emailed_jobs), 0, 'a skipped alert showed nobody anything');
delete from public.emails;
select public.emails_queue_job_alerts((select day from d));
create temp table claimed as select * from public.emails_claim(10, 100);
select is((select turned_off from claimed), array['newsletter'], 'the sender sees job alerts are on');
update public.emails set status = 'sent', sent_at = now(), data = '{}'::jsonb;
select is((select count(*)::int from public.emailed_jobs), 5, 'a sent alert is remembered');

select public.emails_queue_job_alerts((select day + 2 from d));
select is(pg_temp.titles(), 'Alert job 11, Alert job 12, Alert job 13, Alert job 14, Alert job 15',
  'the next alert brings other jobs');
update public.emails set status = 'sent', data = '{}'::jsonb where status = 'queued';
select public.emails_queue_job_alerts((select day + 4 from d));
select is(pg_temp.titles(), 'Alert job 16, Alert job 17, Alert job 18, Alert job 19, Alert job 20',
  '... from the 20 best');
update public.emails set status = 'sent', data = '{}'::jsonb where status = 'queued';
select is(public.emails_queue_job_alerts((select day + 6 from d)), 0, 'nothing new, no email');

-- A better match arrives.
insert into public.jobs (id, source_id, external_id, url, title, dedupe_key) values
  ('e2000000-0000-0000-0000-000000000099', 'alerttest', '99', 'https://jobs.example/99', 'Fresh job', 'alerttest99');
insert into public.job_matches (user_id, job_id, rank, score, label) values
  ('e1000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000099', 1, 0.95, 'strong');
select is(public.emails_queue_job_alerts((select day + 6 from d)), 1, 'one new match is enough');
select is(pg_temp.titles(), 'Fresh job', '... and comes alone');

-- Turned off while it waits.
select public.email_preference_set('e1000000-0000-0000-0000-000000000001', 'job_alerts', false, 'v1');
select ok((select 'job_alerts' = any (turned_off) from public.emails_claim(10, 100)),
  'turning alerts off stops one that is waiting');
select is(public.emails_queue_job_alerts((select day + 8 from d)), 0, '... and there are no more');

set local role authenticated;
set local request.jwt.claims = '{"sub": "e1000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select throws_ok('select * from public.emailed_jobs', '42501', null, 'signed-in users can''t read the table');
reset role;

select * from finish();
rollback;

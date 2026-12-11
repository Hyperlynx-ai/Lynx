-- Run with: pnpm db:test
begin;
select plan(38);

-- Synthetic users only (policy PRIV-01).
insert into auth.users (id, email, raw_user_meta_data) values
  ('f0000000-0000-0000-0000-000000000001', 'rae@profile-co.test', '{"role": "recruiter", "full_name": "Rae Recruiter"}'),
  ('f0000000-0000-0000-0000-000000000002', 'ola@other-co.test', '{"role": "recruiter", "full_name": "Ola Other"}'),
  ('f0000000-0000-0000-0000-000000000003', 'nia@example.test', '{"full_name": "Nia van der Berg"}'),
  ('f0000000-0000-0000-0000-000000000004', 'oli@example.test', '{"full_name": "Oli"}'),
  ('f0000000-0000-0000-0000-000000000005', 'pat@example.test', '{"full_name": "Pat Applicant"}'),
  ('f0000000-0000-0000-0000-000000000006', 'kai@example.test', '{"full_name": "Kai Fourth"}'),
  ('f0000000-0000-0000-0000-000000000007', 'uma@example.test', '{"full_name": "Uma Unlisted"}'),
  ('f0000000-0000-0000-0000-000000000008', 'sam@pending-co.test', '{"role": "recruiter"}');
select public.company_create('f0000000-0000-0000-0000-000000000001', 'Profile Co', 'https://profile-co.test',
  'profile-co.test', 'profile-co.test', true, 'NL', null);
select public.company_create('f0000000-0000-0000-0000-000000000002', 'Other Co', 'https://other-co.test',
  'other-co.test', 'other-co.test', true, 'NL', null);
select public.company_create('f0000000-0000-0000-0000-000000000008', 'Pending Co', 'https://pending-co.test',
  'pending-co.test', 'pending-co.test', true, 'NL', null);
update public.companies set status = 'approved', is_affiliated = true
  where email_domain in ('profile-co.test', 'other-co.test');

-- Five visible candidates; all but Uma are listed in the index.
update public.candidate_search set listed = false;
insert into public.candidates (user_id, target_roles, countries, experience_level, visible_to_recruiters, onboarded_at)
select id, '{Data Analyst}', '{NL}', 'mid', true, now() from auth.users
where id in ('f0000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000004',
  'f0000000-0000-0000-0000-000000000005', 'f0000000-0000-0000-0000-000000000006',
  'f0000000-0000-0000-0000-000000000007');
update public.candidate_search set listed = true, cv_version_id = gen_random_uuid(),
  headline = 'Data analyst', skills = '{sql}', embedding = array_fill(0.1, array[768])::extensions.halfvec,
  requested_at = null, indexed_at = now()
where user_id in ('f0000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000004',
  'f0000000-0000-0000-0000-000000000005', 'f0000000-0000-0000-0000-000000000006');

-- Profile Co publishes a job and closes another; Pat applied to the open one.
insert into public.job_postings (id, company_id, status, title, employment_type, field, seniority, country, description)
select x.id, c.id, x.status, x.title, 'full_time', 'data_ai', 'entry', 'NL', repeat('Analyse data. ', 10)
from public.companies c,
  (values ('f1000000-0000-0000-0000-000000000001'::uuid, 'published', 'Profiletest Analyst'),
          ('f1000000-0000-0000-0000-000000000002'::uuid, 'closed', 'Closed Analyst')) as x (id, status, title)
where c.email_domain = 'profile-co.test';
insert into public.job_postings (id, company_id, status, title, employment_type, field, seniority, country, description)
select 'f1000000-0000-0000-0000-000000000003', id, 'published', 'Other Analyst', 'full_time', 'data_ai',
  'entry', 'NL', repeat('Analyse data. ', 10)
from public.companies where email_domain = 'other-co.test';
insert into public.applications (posting_id, company_id, candidate_id)
select id, company_id, 'f0000000-0000-0000-0000-000000000005'
from public.job_postings where id = 'f1000000-0000-0000-0000-000000000001';

-- Nobody reads or runs any of it but the API.
set local role authenticated;
set local request.jwt.claims = '{"sub": "f0000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select throws_ok($$ select * from public.candidate_profile_views $$, '42501', null,
  'recruiters can''t read the view log');
select throws_ok($$ select * from public.shortlists $$, '42501', null, 'or shortlists directly');
select throws_ok($$ select * from public.candidate_invites $$, '42501', null, 'or invitations');
select throws_ok(
  $$ select * from public.candidate_profile_open('f0000000-0000-0000-0000-000000000001',
       'f0000000-0000-0000-0000-000000000003', null, 50) $$, '42501', null,
  'or open a profile without the API');
reset role;

create function pg_temp.open(candidate text, max integer default 2)
returns table (allowed boolean, applicant boolean, counted boolean, used integer, next_free_at timestamptz)
language sql as $$
  select * from public.candidate_profile_open('f0000000-0000-0000-0000-000000000001', candidate::uuid, null, max)
$$;

-- Opening profiles.
select is((select count(*)::int from pg_temp.open('f0000000-0000-0000-0000-000000000007')), 0,
  'a candidate who isn''t listed can''t be opened');
select is((select count(*)::int from pg_temp.open('f0000000-0000-0000-0000-000000000001')), 0,
  'nor can recruiters open themselves');
select is((select row(allowed, counted, used)::text from pg_temp.open('f0000000-0000-0000-0000-000000000003')),
  '(t,t,1)', 'the first opening of a profile takes one view');
select is((select row(allowed, counted, used)::text from pg_temp.open('f0000000-0000-0000-0000-000000000003')),
  '(t,f,1)', 'reopening it within 24 hours is free');
select is((select count(*)::int from public.candidate_profile_views
           where candidate_id = 'f0000000-0000-0000-0000-000000000003'), 1,
  'a reload within minutes isn''t logged again');
select is((select row(allowed, counted, used)::text from pg_temp.open('f0000000-0000-0000-0000-000000000004')),
  '(t,t,2)', 'another profile takes another view');
select is((select row(allowed, applicant, counted)::text from pg_temp.open('f0000000-0000-0000-0000-000000000005')),
  '(t,t,f)', 'applicants to the company never count, even at the limit');
select is((select row(allowed, used)::text from pg_temp.open('f0000000-0000-0000-0000-000000000006')),
  '(f,2)', 'past the limit a new profile is refused');
select isnt((select next_free_at from pg_temp.open('f0000000-0000-0000-0000-000000000006')), null,
  'with the time the next view frees up');
select is((select count(*)::int from public.candidate_profile_views
           where candidate_id = 'f0000000-0000-0000-0000-000000000006'), 0,
  'a refused opening isn''t logged');
select is((select count(*)::int from public.candidate_profile_views
           where recruiter_id = 'f0000000-0000-0000-0000-000000000001'), 3,
  'every opening shown is logged');
select throws_ok(
  $$ select * from public.candidate_profile_open('f0000000-0000-0000-0000-000000000008',
       'f0000000-0000-0000-0000-000000000003', null, 50) $$, '42501', 'company_not_approved',
  'recruiters of companies waiting for approval open nothing');

-- Shortlists: shared by the company, read live.
select public.shortlist_create('f0000000-0000-0000-0000-000000000001', ' Analysts ', 1) as list \gset
select is((select name from public.shortlists where id = :'list'), 'Analysts',
  'a recruiter creates a shortlist for the company');
select throws_ok($$ select public.shortlist_create('f0000000-0000-0000-0000-000000000001', 'More', 1) $$,
  'P0001', 'shortlist_limit', 'up to the company''s limit of lists');
create function pg_temp.add(list uuid, candidate text, who text default 'f0000000-0000-0000-0000-000000000001')
returns text language sql as $$ select public.shortlist_add(list, candidate::uuid, who::uuid, 2) $$;
select is(pg_temp.add(:'list', 'f0000000-0000-0000-0000-000000000003'), 'added', 'and adds a candidate');
select is(pg_temp.add(:'list', 'f0000000-0000-0000-0000-000000000003'), 'exists', 'once');
select is(pg_temp.add(:'list', 'f0000000-0000-0000-0000-000000000007'), 'not_found',
  'only candidates who can be found');
select is(pg_temp.add(:'list', 'f0000000-0000-0000-0000-000000000004', 'f0000000-0000-0000-0000-000000000002'),
  'not_found', 'other companies can''t add to it');
select is(pg_temp.add(:'list', 'f0000000-0000-0000-0000-000000000004'), 'added', 'a second candidate');
select is(pg_temp.add(:'list', 'f0000000-0000-0000-0000-000000000006'), 'full', 'up to the list''s limit');
-- Uma was findable when she was added, and isn't any more.
insert into public.shortlist_candidates (shortlist_id, candidate_id)
  values (:'list', 'f0000000-0000-0000-0000-000000000007');
select is((select array_agg(short_name order by short_name)
           from public.shortlist_page(:'list', 'f0000000-0000-0000-0000-000000000001')),
  array['Nia B.', 'Oli'], 'a shortlist shows findable candidates by first name and initial');
select is((select count(*)::int
           from public.shortlist_page(:'list', 'f0000000-0000-0000-0000-000000000002')),
  0, 'other companies can''t read it');
select is((select candidates from public.shortlist_summaries('f0000000-0000-0000-0000-000000000001')), 2,
  'the count leaves out candidates who can''t be found');
select is((select count(*)::int from public.shortlist_summaries('f0000000-0000-0000-0000-000000000002')), 0,
  'other companies don''t see the list');

-- Invitations.
create function pg_temp.invite(candidate text, posting text, max integer default 10)
returns uuid language sql as $$
  select public.candidate_invite('f0000000-0000-0000-0000-000000000001', candidate::uuid, posting::uuid, max)
$$;
select isnt(pg_temp.invite('f0000000-0000-0000-0000-000000000003', 'f1000000-0000-0000-0000-000000000001'), null,
  'a recruiter invites a candidate to apply');
select is(
  (select row(title, href)::text from public.notifications
   where user_id = 'f0000000-0000-0000-0000-000000000003' and kind = 'job_invite'),
  row('Profile Co invites you to apply for Profiletest Analyst',
      '/app/opportunities/' || (select job_id from public.job_postings
                                where id = 'f1000000-0000-0000-0000-000000000001'))::text,
  'the candidate is notified with a link to the job');
select throws_ok(
  $$ select pg_temp.invite('f0000000-0000-0000-0000-000000000003', 'f1000000-0000-0000-0000-000000000001') $$,
  'P0001', 'already_invited', 'once per job');
select throws_ok(
  $$ select pg_temp.invite('f0000000-0000-0000-0000-000000000005', 'f1000000-0000-0000-0000-000000000001') $$,
  'P0001', 'already_applied', 'not someone who already applied');
select throws_ok(
  $$ select pg_temp.invite('f0000000-0000-0000-0000-000000000007', 'f1000000-0000-0000-0000-000000000001') $$,
  'P0002', 'not_found', 'not someone who can''t be found');
select throws_ok(
  $$ select pg_temp.invite('f0000000-0000-0000-0000-000000000004', 'f1000000-0000-0000-0000-000000000002') $$,
  'P0001', 'job_not_open', 'not to a closed job');
select throws_ok(
  $$ select pg_temp.invite('f0000000-0000-0000-0000-000000000004', 'f1000000-0000-0000-0000-000000000003') $$,
  'P0001', 'job_not_open', 'not to another company''s job');
select throws_ok(
  $$ select pg_temp.invite('f0000000-0000-0000-0000-000000000004', 'f1000000-0000-0000-0000-000000000001', 1) $$,
  'P0001', 'invite_limit', 'and only so many a day');

-- A candidate who deletes their account takes all of it with them.
select lives_ok($$ delete from auth.users where id = 'f0000000-0000-0000-0000-000000000003' $$,
  'a viewed, shortlisted and invited candidate can delete their account');
select is(
  (select count(*)::int from public.candidate_profile_views where candidate_id = 'f0000000-0000-0000-0000-000000000003')
  + (select count(*)::int from public.shortlist_candidates where candidate_id = 'f0000000-0000-0000-0000-000000000003')
  + (select count(*)::int from public.candidate_invites where candidate_id = 'f0000000-0000-0000-0000-000000000003'),
  0, 'and the views, shortlist entries and invitations go with it');

select * from finish();
rollback;

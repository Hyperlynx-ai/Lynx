-- Run with: pnpm db:test
begin;
select plan(14);

-- Synthetic users only (policy PRIV-01).
insert into auth.users (id, email, raw_user_meta_data) values
  ('d0000000-0000-0000-0000-000000000001', 'ada@posting-co.test', '{"role": "recruiter"}'),
  ('d0000000-0000-0000-0000-000000000002', 'cy@other-posting.test', '{"role": "recruiter"}'),
  ('d0000000-0000-0000-0000-000000000003', 'cand@example.test', '{}');
select public.company_create('d0000000-0000-0000-0000-000000000001', 'Posting Co', 'https://posting-co.test',
  'posting-co.test', 'posting-co.test', true, 'NL', null);
insert into public.job_postings (id, company_id, title, employment_type, field, seniority, country, city,
  salary_min, salary_max, salary_currency, salary_period, description)
select 'd1000000-0000-0000-0000-000000000001', id, 'Postingtest Analyst', 'full_time', 'data_ai', 'entry',
  'NL', 'Amsterdam', 3000, 4500, 'EUR', 'month', 'Analyse data.'
from public.companies where email_domain = 'posting-co.test';

select is(
  (select count(*)::int from public.jobs where external_id = 'd1000000-0000-0000-0000-000000000001'), 0,
  'drafts stay out of the feed');

-- Published by a company still waiting for approval: not in the feed yet.
update public.job_postings set status = 'published' where id = 'd1000000-0000-0000-0000-000000000001';
select isnt((select job_id from public.job_postings where id = 'd1000000-0000-0000-0000-000000000001'), null,
  'publishing gives the posting its feed id');
select is(
  (select count(*)::int from public.jobs where external_id = 'd1000000-0000-0000-0000-000000000001'), 0,
  'a pending company''s jobs stay out of the feed');

-- Approval brings it in, affiliated, with the salary written out.
update public.companies set status = 'approved', is_affiliated = true where email_domain = 'posting-co.test';
select results_eq(
  $$select source_id, is_affiliated, status, company, salary_text, url
    from public.jobs where external_id = 'd1000000-0000-0000-0000-000000000001'$$,
  $$select 'hyperlynx', true, 'active', 'Posting Co', 'EUR 3,000–4,500 a month',
    '/app/opportunities/' || (select job_id from public.job_postings where id = 'd1000000-0000-0000-0000-000000000001')$$,
  'approval puts published jobs in the feed as Affiliated');

-- Edits follow; a new text clears the embedding.
update public.jobs set embedding = array_fill(0.1, array[768])::extensions.halfvec(768)
  where external_id = 'd1000000-0000-0000-0000-000000000001';
update public.job_postings set title = 'Postingtest Data Analyst' where id = 'd1000000-0000-0000-0000-000000000001';
select results_eq(
  $$select title, embedding is null from public.jobs where external_id = 'd1000000-0000-0000-0000-000000000001'$$,
  $$values ('Postingtest Data Analyst', true)$$,
  'edits reach the feed and the job is embedded again');

-- Candidates see it, and can ask for affiliated jobs only.
insert into public.candidates (user_id, target_roles, countries) values
  ('d0000000-0000-0000-0000-000000000003', '{Analyst}', '{NL}');
set local role authenticated;
set local request.jwt.claims = '{"sub": "d0000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is(
  (select array_agg(title) from public.opportunity_feed('jobs', 'postingtest', p_affiliated => true)),
  array['Postingtest Data Analyst'], 'the feed can show affiliated jobs only');
select is((select count(*)::int from public.job_postings), 0, 'candidates don''t read postings');
reset role;

-- Recruiters read only their company's postings and can't write them directly.
set local role authenticated;
set local request.jwt.claims = '{"sub": "d0000000-0000-0000-0000-000000000001", "role": "authenticated"}';
select is((select count(*)::int from public.job_postings), 1, 'recruiters read their postings');
select throws_ok(
  $$update public.job_postings set status = 'published'$$, '42501', null,
  'recruiters don''t write postings directly');
set local request.jwt.claims = '{"sub": "d0000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from public.job_postings), 0, 'other companies see nothing');
reset role;

-- Closing, or withdrawing the company's approval, takes it out of the feed.
update public.job_postings set status = 'closed' where id = 'd1000000-0000-0000-0000-000000000001';
select results_eq(
  $$select status from public.jobs where external_id = 'd1000000-0000-0000-0000-000000000001'$$,
  $$values ('expired')$$, 'closing expires the feed copy');
select isnt((select closed_at from public.job_postings where id = 'd1000000-0000-0000-0000-000000000001'), null,
  'closing is dated');
update public.job_postings set status = 'published' where id = 'd1000000-0000-0000-0000-000000000001';
update public.companies set status = 'rejected', is_affiliated = false where email_domain = 'posting-co.test';
select results_eq(
  $$select status from public.jobs where external_id = 'd1000000-0000-0000-0000-000000000001'$$,
  $$values ('expired')$$, 'a rejected company''s jobs leave the feed');

-- The Hyperlynx source can't be switched on or run.
select throws_ok(
  $$update public.job_sources set enabled = true where id = 'hyperlynx'$$, '23514', null,
  'the Hyperlynx source is never fetched');

select * from finish();
rollback;

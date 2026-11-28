-- Run with: pnpm db:test
begin;
select plan(15);

-- Synthetic users only (policy PRIV-01).
insert into auth.users (id, email, raw_user_meta_data) values
  ('c0000000-0000-0000-0000-000000000001', 'ada@acme-co.test', '{"role": "recruiter"}'),
  ('c0000000-0000-0000-0000-000000000002', 'bo@acme-co.test', '{"role": "recruiter"}'),
  ('c0000000-0000-0000-0000-000000000003', 'cy@other-co.test', '{"role": "recruiter"}'),
  ('c0000000-0000-0000-0000-000000000004', 'dee@example.test', '{}'),
  ('c0000000-0000-0000-0000-000000000005', 'eve@acme-co.test', '{"role": "recruiter"}');

-- Creating a company makes the recruiter its admin.
select lives_ok(
  $$select public.company_create('c0000000-0000-0000-0000-000000000001', 'Acme', 'https://acme-co.test',
    'acme-co.test', 'acme-co.test', true, 'AE', null)$$,
  'a recruiter creates a company');
select is(
  (select company_role from public.company_members where user_id = 'c0000000-0000-0000-0000-000000000001'),
  'admin', 'the creator is the company admin');
select is(
  (select status from public.companies where email_domain = 'acme-co.test'), 'pending',
  'a new company waits for review');

select throws_ok(
  $$select public.company_create('c0000000-0000-0000-0000-000000000002', 'Acme 2', 'https://acme-co.test',
    'acme-co.test', 'acme-co.test', true, null, null)$$,
  'P0001', 'domain_taken', 'one company per email domain');
select throws_ok(
  $$select public.company_create('c0000000-0000-0000-0000-000000000001', 'Again', 'https://again.test',
    'again.test', 'again.test', true, null, null)$$,
  'P0001', 'already_member', 'one company per person');
select throws_ok(
  $$insert into public.company_members (user_id, company_id)
    select 'c0000000-0000-0000-0000-000000000004', id from public.companies where email_domain = 'acme-co.test'$$,
  '23514', null, 'candidates cannot join a company');

-- Invites: the token hash, the address and the expiry must all match.
insert into public.company_invites (company_id, email, token_hash)
  select id, 'bo@acme-co.test', repeat('a', 64) from public.companies where email_domain = 'acme-co.test';
insert into public.company_invites (company_id, email, token_hash, expires_at)
  select id, 'eve@acme-co.test', repeat('b', 64), now() - interval '1 day'
  from public.companies where email_domain = 'acme-co.test';

select throws_ok(
  $$select public.company_invite_accept('c0000000-0000-0000-0000-000000000003', 'cy@other-co.test', repeat('a', 64))$$,
  'P0001', 'invite_other_email', 'an invite works only for its address');
select throws_ok(
  $$select public.company_invite_accept('c0000000-0000-0000-0000-000000000005', 'eve@acme-co.test', repeat('b', 64))$$,
  'P0001', 'invite_invalid', 'expired invites are refused');
select lives_ok(
  $$select public.company_invite_accept('c0000000-0000-0000-0000-000000000002', 'BO@acme-co.test', repeat('a', 64))$$,
  'the invited colleague joins');
select throws_ok(
  $$select public.company_invite_accept('c0000000-0000-0000-0000-000000000002', 'bo@acme-co.test', repeat('a', 64))$$,
  'P0001', 'invite_invalid', 'an invite works once');

-- Row-level security: colleagues see each other; others see nothing; nobody writes.
set local role authenticated;
set local request.jwt.claims = '{"sub": "c0000000-0000-0000-0000-000000000002", "role": "authenticated"}';
select is((select count(*)::int from public.company_members), 2, 'colleagues see each other');
select is((select count(*)::int from public.company_invites), 0, 'members don''t see invites');
select throws_ok(
  $$update public.companies set status = 'approved'$$,
  '42501', null, 'recruiters cannot approve their own company');

set local request.jwt.claims = '{"sub": "c0000000-0000-0000-0000-000000000003", "role": "authenticated"}';
select is((select count(*)::int from public.companies), 0, 'other recruiters see nothing');
reset role;

-- When the admin leaves, the colleague becomes admin.
delete from public.company_members where user_id = 'c0000000-0000-0000-0000-000000000001';
select is(
  (select company_role from public.company_members where user_id = 'c0000000-0000-0000-0000-000000000002'),
  'admin', 'a company keeps an admin');

select * from finish();
rollback;

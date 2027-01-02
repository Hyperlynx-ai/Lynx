-- Run with: pnpm db:test
begin;
select plan(36);

-- Synthetic people only (policy PRIV-01).
insert into auth.users (id, email, raw_user_meta_data) values
  ('cc000000-0000-0000-0000-000000000001', 'asha@example.test', '{}'),
  ('cc000000-0000-0000-0000-000000000002', 'ben@example.test', '{}');
insert into public.customer_sources (id, kind, name) values
  ('cc000000-0000-0000-0000-0000000000a1', 'partner', 'Sample Partner');

-- A new sheet of the partner, or the same list again.
create function pg_temp.import(p_rows jsonb, p_dry boolean default false) returns jsonb
language sql as $$
  select public.customer_rows_import(
    (select id from public.customer_lists where sheet_id = 'sheet-sheet-sheet-sheet'),
    '{"source_id": "cc000000-0000-0000-0000-0000000000a1", "programme_id": "core-dubai",
      "kind": "google_sheet", "name": "Sample list", "sheet_id": "sheet-sheet-sheet-sheet",
      "sheet_tab": "Payments", "columns": {"email": "Email"}}',
    p_rows, p_dry);
$$;
-- Only this test's rows: the local database may hold others.
create function pg_temp.list_rows() returns setof public.customer_list_rows
language sql as $$
  select r.* from public.customer_list_rows r join public.customer_lists l on l.id = r.list_id
  where l.source_id = 'cc000000-0000-0000-0000-0000000000a1';
$$;
create function pg_temp.place(p_email text) returns public.enrolments
language sql as $$ select * from public.enrolments where email = p_email; $$;

create temp table rows_1 as select '[
  {"key": "pay_1", "line": 2, "name": "Asha Rao", "email": "asha@example.test",
    "phone": "+919876543210", "payment_ref": "pay_1", "problems": [], "blocked": false},
  {"key": "pay_2", "line": 3, "name": "Ben Roy", "email": "ben@example.test",
    "payment_ref": "pay_2", "problems": ["phone_unreadable"], "blocked": false},
  {"key": "pay_3", "line": 4, "name": "Asha Rao", "email": "asha@example.test",
    "payment_ref": "pay_3", "problems": [], "blocked": false},
  {"key": "line:5", "line": 5, "name": "No Address", "problems": ["email_missing"],
    "blocked": true}]'::jsonb as rows;

select is(pg_temp.import((select rows from rows_1), true),
  '{"added": 2, "updated": 0, "unchanged": 0, "duplicates": 1, "problems": 1, "missing": 0}',
  'a preview counts what would happen');
select is((select count(*) from public.customer_lists
    where source_id = 'cc000000-0000-0000-0000-0000000000a1'), 0::bigint,
  'a preview keeps nothing');
select is(pg_temp.import((select rows from rows_1)) - 'list',
  '{"added": 2, "updated": 0, "unchanged": 0, "duplicates": 1, "problems": 1, "missing": 0}',
  'the real import does what the preview said');
select is((pg_temp.place('asha@example.test')).source_id,
  'cc000000-0000-0000-0000-0000000000a1'::uuid, 'the customer has the partner as source');
select is(
  (select enrolment_id from pg_temp.list_rows() where row_key = 'pay_3'),
  (pg_temp.place('asha@example.test')).id, 'the second payment points to the first place');
select is((select details ->> 'name' from pg_temp.list_rows() where row_key = 'line:5'),
  'No Address', 'a bad row keeps what it said');
select is((select details from pg_temp.list_rows() where row_key = 'pay_1'), null,
  'a good row keeps no second copy');

update public.customer_list_rows set dismissed_at = now() where row_key in ('pay_3', 'line:5')
  and list_id in (select list_id from pg_temp.list_rows());
select is(pg_temp.import((select rows from rows_1)) - 'list',
  '{"added": 0, "updated": 0, "unchanged": 2, "duplicates": 1, "problems": 1, "missing": 0}',
  'reading the same sheet again adds nobody');
select is((select count(*) from pg_temp.list_rows() where dismissed_at is not null),
  2::bigint, 'rows an admin has seen stay seen');

-- The partner corrects Ben and the bad row, and Asha's row disappears.
select is(pg_temp.import('[
  {"key": "pay_2", "line": 2, "name": "Ben Roy", "email": "ben.roy@example.test",
    "payment_ref": "pay_2", "problems": [], "blocked": false},
  {"key": "pay_4", "line": 3, "name": "No Address", "email": "found@example.test",
    "payment_ref": "pay_4", "problems": [], "blocked": false}]') - 'list',
  '{"added": 1, "updated": 1, "unchanged": 0, "duplicates": 0, "problems": 0, "missing": 1}',
  'corrections are followed and missing rows noticed');
select is((pg_temp.place('ben.roy@example.test')).payment_ref, 'pay_2', 'Ben has the new address');
select is((select count(*) from pg_temp.list_rows() where status in ('problem', 'duplicate')),
  0::bigint, 'problems that left the sheet are gone');
select isnt((select missing_since from pg_temp.list_rows() where row_key = 'pay_1'), null,
  'the missing customer is marked');
select is((pg_temp.place('asha@example.test')).status, 'open', 'but keeps the place');

-- Files of one partner for one programme are one list.
select lives_ok($$
  select public.customer_rows_import(null,
    '{"source_id": "cc000000-0000-0000-0000-0000000000a1", "programme_id": "core-dubai",
      "kind": "upload", "name": "Files", "columns": {"email": "Mail"}}',
    '[{"key": "pay_1", "line": 2, "email": "asha@example.test", "payment_ref": "pay_1"}]', false)
  from generate_series(1, 2)$$, 'two files of a partner');
select is((select count(*) from public.customer_lists where kind = 'upload'
    and source_id = 'cc000000-0000-0000-0000-0000000000a1'), 1::bigint,
  'become one list');
select is((select count(*) from public.enrolments where programme_id = 'core-dubai'
    and payment_ref = 'pay_1'), 1::bigint, 'and a customer from the sheet isn''t added again');

-- Personal links.
select is(public.enrolment_join((pg_temp.place('asha@example.test')).id, 2,
  'cc000000-0000-0000-0000-000000000001'), 'invalid', 'a link with another version is refused');
select is(public.enrolment_join((pg_temp.place('asha@example.test')).id, 1,
  'cc000000-0000-0000-0000-000000000001'), 'joined', 'the link opens the place');
select is(public.enrolment_join((pg_temp.place('asha@example.test')).id, 1,
  'cc000000-0000-0000-0000-000000000001'), 'joined', 'again is fine');
select is(public.enrolment_join((pg_temp.place('asha@example.test')).id, 1,
  'cc000000-0000-0000-0000-000000000002'), 'used', 'nobody else can use it');
select is(public.enrolment_join((pg_temp.place('ben.roy@example.test')).id, 1,
  'cc000000-0000-0000-0000-000000000001'), 'already_in', 'one place per account');
update public.enrolments set status = 'cancelled', cancelled_at = now()
  where email = 'ben.roy@example.test';
select is(public.enrolment_join((pg_temp.place('ben.roy@example.test')).id, 1,
  'cc000000-0000-0000-0000-000000000002'), 'ended', 'a cancelled place can''t be opened');

-- Channels.
insert into public.customer_sources (kind, name, slug)
  values ('channel', 'Sample Channel', 'sample-channel');
select is(public.source_visit('sample-channel'), true, 'a channel link exists');
select is(public.source_visit('sample-channel'), true, 'and is counted again');
select is(public.source_visit('nowhere'), false, 'an unknown link doesn''t');
insert into public.account_sources (user_id, source_id)
  select 'cc000000-0000-0000-0000-000000000001', id from public.customer_sources
  where slug = 'sample-channel';
select results_eq(
  $$select t.visits, t.accounts from public.customer_source_totals() t
    join public.customer_sources s on s.id = t.source_id where s.slug = 'sample-channel'$$,
  $$values (2, 1)$$, 'visits and accounts per channel');
select results_eq(
  $$select open, joined, cancelled from public.customer_source_totals()
    where source_id = 'cc000000-0000-0000-0000-0000000000a1'$$,
  $$values (1, 1, 1)$$, 'customers per partner');

-- Deleted accounts and erased customers. Both of Asha's payments are in the sheet.
select is(pg_temp.import((select rows from rows_1)) -> 'duplicates', '1',
  'her second payment is a duplicate again');
create temp table asha as select id from public.enrolments where email = 'asha@example.test';
delete from auth.users where id = 'cc000000-0000-0000-0000-000000000001';
select results_eq(
  $$select status, name, email, phone, payment_ref from public.enrolments
    where id = (select id from asha)$$,
  $$values ('cancelled', null::text, null::text, null::text, 'pay_1')$$,
  'deleting the account removes the details');
update public.enrolments set email = null where email = 'found@example.test';
select is((select count(*) from public.customer_list_rows r join asha on r.enrolment_id = asha.id
    where r.status = 'removed' and r.details is null), 3::bigint,
  'all her rows, in both lists, are emptied');
select is((select status from pg_temp.list_rows() where row_key = 'pay_4'), 'removed',
  'erasing a customer marks the row');
select is(pg_temp.import((select rows from rows_1)) - 'list' -> 'added', '0',
  'the next read brings nobody back');

-- Nobody reads or writes any of it directly.
set local role authenticated;
select throws_ok('select * from public.enrolments', '42501', null, 'customers are not readable');
select throws_ok('select * from public.customer_list_rows', '42501', null, 'rows are not readable');
select throws_ok($$select public.enrolment_join(gen_random_uuid(), 1, gen_random_uuid())$$,
  '42501', null, 'only the API joins people');
reset role;

select * from finish();
rollback;

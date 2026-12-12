-- Run with: pnpm db:test
begin;
select plan(10);

insert into auth.users (id, email, raw_user_meta_data) values
  ('c7000000-0000-0000-0000-000000000001', 'chat-1@example.test', '{}'),
  ('c7000000-0000-0000-0000-000000000002', 'chat-2@example.test', '{}');

-- apps/api writes chats and messages with the secret key.
insert into public.lynx_chats (id, user_id, area, title, last_message_at) values
  ('c7100000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000001',
   'candidate', 'Data analyst roles in Dubai', '2026-12-01 10:00+00'),
  ('c7100000-0000-0000-0000-000000000002', 'c7000000-0000-0000-0000-000000000002',
   'candidate', 'My CV summary', '2026-12-01 10:00+00');
insert into public.lynx_messages (chat_id, user_id, role, content) values
  ('c7100000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000001',
   'user', 'Any data analyst roles in Dubai?'),
  ('c7100000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000001',
   'assistant', 'Two of your matches fit.'),
  ('c7100000-0000-0000-0000-000000000002', 'c7000000-0000-0000-0000-000000000002',
   'user', 'Can you check my summary?');

select ok(
  (select last_message_at > '2026-12-02' from public.lynx_chats
    where id = 'c7100000-0000-0000-0000-000000000001'),
  'a new message moves its chat to the top of the list');

select throws_ok(
  $$ insert into public.lynx_messages (chat_id, user_id, role, content)
     values ('c7100000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000002',
             'user', 'not mine') $$,
  '23503', null, 'a message belongs to its chat''s owner');

set local role authenticated;
set local request.jwt.claims = '{"sub": "c7000000-0000-0000-0000-000000000001", "role": "authenticated"}';

select is((select count(*)::int from public.lynx_chats), 1, 'people see only their own chats');
select is((select count(*)::int from public.lynx_messages), 2, 'and only their own messages');
select throws_ok(
  $$ insert into public.lynx_chats (user_id, area, title)
     values ('c7000000-0000-0000-0000-000000000001', 'candidate', 'x') $$,
  '42501', null, 'people cannot create chats directly');
select throws_ok(
  $$ insert into public.lynx_messages (chat_id, user_id, role, content)
     values ('c7100000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000001',
             'assistant', 'I promise you the job') $$,
  '42501', null, 'people cannot write Lynx''s messages');
select throws_ok(
  $$ update public.lynx_messages set content = 'edited' $$,
  '42501', null, 'people cannot edit messages');
select throws_ok(
  $$ delete from public.lynx_chats $$,
  '42501', null, 'chats are deleted through the API');

reset role;
delete from public.lynx_chats where id = 'c7100000-0000-0000-0000-000000000002';
select is(
  (select count(*)::int from public.lynx_messages
    where chat_id = 'c7100000-0000-0000-0000-000000000002'),
  0, 'deleting a chat deletes its messages');

delete from auth.users where id = 'c7000000-0000-0000-0000-000000000001';
select is(
  (select count(*)::int from public.lynx_messages
    where user_id = 'c7000000-0000-0000-0000-000000000001'),
  0, 'deleting the account deletes the chats and messages');

select * from finish();
rollback;

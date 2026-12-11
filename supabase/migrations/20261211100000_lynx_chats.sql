-- Chats with Lynx (chunk 7.1, ADR 0015): several named chats per person, kept
-- until they delete them, in "Download my data", deleted with the account.
-- Candidates now; recruiters from 7.4 (`area`).
--
-- People read their own chats and messages. Everything is written by apps/api
-- with the secret key after checking the caller (what Lynx said must not be
-- editable by the person it said it to, and the API owns the daily cap).

create table public.lynx_chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  area text not null check (area in ('candidate', 'recruiter')),
  title text not null check (char_length(title) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- When the last message was added: the chat list is ordered by it.
  last_message_at timestamptz not null default now(),
  -- Lets each message point at its chat and owner together (below).
  unique (id, user_id)
);

comment on table public.lynx_chats is
  'A person''s chats with Lynx (7.1). Read by their owner; written by apps/api.';

create index lynx_chats_user on public.lynx_chats (user_id, area, last_message_at desc);

create trigger lynx_chats_touch_updated_at
  before update on public.lynx_chats
  for each row execute function public.touch_updated_at();

create table public.lynx_messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null,
  user_id uuid not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) <= 12000),
  -- Things Lynx did in the reply (a saved fact, jobs it found: 7.2).
  cards jsonb not null default '[]' check (jsonb_typeof(cards) = 'array'),
  created_at timestamptz not null default now(),
  -- A message always belongs to its chat's owner.
  foreign key (chat_id, user_id) references public.lynx_chats (id, user_id) on delete cascade
);

comment on table public.lynx_messages is
  'The messages of a Lynx chat (7.1): the person''s and Lynx''s replies. Written by apps/api.';

create index lynx_messages_chat on public.lynx_messages (chat_id, created_at);
create index lynx_messages_user on public.lynx_messages (user_id);

create or replace function public.lynx_messages_touch_chat()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.lynx_chats set last_message_at = new.created_at where id = new.chat_id;
  return new;
end;
$$;

create trigger lynx_messages_touch_chat
  after insert on public.lynx_messages
  for each row execute function public.lynx_messages_touch_chat();

alter table public.lynx_chats enable row level security;
alter table public.lynx_messages enable row level security;

create policy "lynx_chats: read own"
  on public.lynx_chats for select to authenticated
  using (user_id = (select auth.uid()));

create policy "lynx_messages: read own"
  on public.lynx_messages for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.lynx_chats from anon;
revoke all on public.lynx_messages from anon;
revoke insert, update, delete on public.lynx_chats from authenticated;
revoke insert, update, delete on public.lynx_messages from authenticated;
revoke execute on function public.lynx_messages_touch_chat() from public, anon, authenticated;

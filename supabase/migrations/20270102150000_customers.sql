-- Customers of the Academy's programmes, and where they came from (chunk 9.2,
-- ADR 0017).
--
-- A partner company sells a programme and sends us its customers in a list: a
-- Google Sheet we read every hour, or a file an admin uploads. Each customer
-- becomes an enrolment with exactly one source, kept for good, and a personal
-- link that gives the place to the account that opens it.
--
-- Nobody but the API (service role) reads or writes these tables: they hold
-- the contact details of people who have no account yet.

create table public.programmes (
  id text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  name text not null check (char_length(name) between 2 and 80),
  country text not null check (country ~ '^[A-Z]{2}$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

comment on table public.programmes is
  'What the Academy sells. A programme is for one country: another country is another row.';

insert into public.programmes (id, name, country) values
  ('core-dubai', 'Core Program: Dubai', 'AE');

create table public.customer_sources (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('partner', 'channel')),
  name text not null check (char_length(trim(name)) between 2 and 80),
  -- The short link of a channel: /go/<slug>.
  slug text unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  is_active boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint customer_sources_slug check ((kind = 'channel') = (slug is not null))
);

comment on table public.customer_sources is
  'Where customers come from: a partner company, or one of our own channels.';

create unique index customer_sources_name on public.customer_sources (lower(trim(name)));

insert into public.customer_sources (kind, name, slug) values
  ('channel', 'Instagram', 'instagram'),
  ('channel', 'Facebook', 'facebook'),
  ('channel', 'WhatsApp group', 'whatsapp'),
  ('channel', 'LinkedIn', 'linkedin');

-- How often a channel's short link was opened: a number per day, nothing about
-- the visitor.
create table public.customer_source_visits (
  source_id uuid not null references public.customer_sources (id) on delete cascade,
  day date not null,
  visits integer not null default 0 check (visits >= 0),
  primary key (source_id, day)
);

comment on table public.customer_source_visits is 'Visits through each channel''s short link, per day.';

-- The first source an account came from, kept for the sale that may follow.
create table public.account_sources (
  user_id uuid primary key references auth.users (id) on delete cascade,
  source_id uuid not null references public.customer_sources (id) on delete restrict,
  created_at timestamptz not null default now()
);

comment on table public.account_sources is 'The first channel link each account came through.';

create index account_sources_source on public.account_sources (source_id);

create table public.customer_lists (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.customer_sources (id) on delete restrict,
  -- A list belongs to one programme, so a list of webinar buyers can't open Core.
  programme_id text not null references public.programmes (id) on delete restrict,
  kind text not null check (kind in ('google_sheet', 'upload')),
  name text not null check (char_length(trim(name)) between 2 and 120),
  sheet_id text check (sheet_id ~ '^[A-Za-z0-9_-]{20,100}$'),
  sheet_tab text check (char_length(sheet_tab) between 1 and 100),
  -- Our field -> the column's header in the list, e.g. {"email": "E-mail"}.
  columns jsonb not null check (jsonb_typeof(columns) = 'object' and columns ? 'email'),
  is_active boolean not null default true,
  last_read_at timestamptz,
  last_status text check (last_status in ('ok', 'failed')),
  last_error text check (char_length(last_error) <= 200),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customer_lists_sheet check (
    (kind = 'google_sheet') = (sheet_id is not null and sheet_tab is not null)
  )
);

comment on table public.customer_lists is
  'Customer lists of partners: a Google Sheet read every hour, or files an admin uploads.';

create unique index customer_lists_one_sheet on public.customer_lists (sheet_id, sheet_tab)
  where kind = 'google_sheet';
-- All files of one partner for one programme are one list, so that a customer in
-- two files is recognised and the columns are matched once.
create unique index customer_lists_one_upload on public.customer_lists (source_id, programme_id)
  where kind = 'upload';

create trigger customer_lists_touch_updated_at
  before update on public.customer_lists
  for each row execute function public.touch_updated_at();

create table public.enrolments (
  id uuid primary key default gen_random_uuid(),
  programme_id text not null references public.programmes (id) on delete restrict,
  source_id uuid not null references public.customer_sources (id) on delete restrict,
  list_id uuid references public.customer_lists (id) on delete set null,
  -- The account that opened the personal link; it may use another email address.
  user_id uuid references auth.users (id) on delete set null,
  status text not null default 'open' check (status in ('open', 'joined', 'cancelled')),
  name text check (char_length(name) <= 200),
  email text check (email = lower(email) and char_length(email) between 3 and 320),
  phone text check (phone ~ '^\+[0-9]{8,15}$'),
  -- The partner's payment number, to tell customers and refunds apart.
  payment_ref text check (char_length(payment_ref) between 1 and 100),
  paid_at timestamptz,
  note text check (char_length(note) <= 500),
  -- Part of the link's signature: a new version makes the old link useless.
  link_version integer not null default 1 check (link_version >= 1),
  -- When an admin last copied or downloaded the link, to see who is still to be told.
  link_shared_at timestamptz,
  joined_at timestamptz,
  cancelled_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint enrolments_joined check (status <> 'joined' or joined_at is not null),
  -- Only a cancelled place may have lost its contact details (a deleted account).
  constraint enrolments_contact check (email is not null or status = 'cancelled')
);

comment on table public.enrolments is
  'One customer''s place in a programme, with the source it came from.';

-- One place per person and programme, and one per payment.
create unique index enrolments_email on public.enrolments (programme_id, email)
  where status <> 'cancelled';
create unique index enrolments_payment on public.enrolments (programme_id, payment_ref)
  where payment_ref is not null;
create unique index enrolments_user on public.enrolments (programme_id, user_id)
  where status = 'joined';
create index enrolments_newest on public.enrolments (programme_id, created_at desc);
create index enrolments_source on public.enrolments (source_id);

create trigger enrolments_touch_updated_at
  before update on public.enrolments
  for each row execute function public.touch_updated_at();

create table public.customer_list_rows (
  list_id uuid not null references public.customer_lists (id) on delete cascade,
  -- What identifies the row on the next read: the payment number, else a hash
  -- of the email address, else its line.
  row_key text not null check (char_length(row_key) between 1 and 140),
  line integer not null check (line >= 1),
  -- added: it has an enrolment. duplicate: that person or payment already had
  -- one. problem: it can't be added. removed: the person deleted their account;
  -- the key stays so that the next read doesn't bring them back.
  status text not null check (status in ('added', 'duplicate', 'problem', 'removed')),
  problems text[] not null default '{}',
  -- What the row said, only while an admin has to look at it.
  details jsonb,
  enrolment_id uuid references public.enrolments (id) on delete set null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- Set when a customer's row has gone from the sheet (perhaps a refund).
  missing_since timestamptz,
  -- An admin has looked at it; a new problem shows it again.
  dismissed_at timestamptz,
  primary key (list_id, row_key)
);

comment on table public.customer_list_rows is
  'What became of every row of a customer list.';

create index customer_list_rows_enrolment on public.customer_list_rows (enrolment_id);

alter table public.programmes enable row level security;
alter table public.customer_sources enable row level security;
alter table public.customer_source_visits enable row level security;
alter table public.account_sources enable row level security;
alter table public.customer_lists enable row level security;
alter table public.enrolments enable row level security;
alter table public.customer_list_rows enable row level security;
revoke all on public.programmes, public.customer_sources, public.customer_source_visits,
  public.account_sources, public.customer_lists, public.enrolments, public.customer_list_rows
  from anon, authenticated;

-- Deleting an account removes the person's details here too; what stays is that
-- a place from this source existed.
create function public.enrolments_forget_person()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.user_id := null;
  new.status := 'cancelled';
  new.cancelled_at := coalesce(new.cancelled_at, now());
  new.name := null;
  new.email := null;
  new.phone := null;
  new.note := null;
  update public.customer_list_rows
    set status = 'removed', details = null, problems = '{}', missing_since = null
    where enrolment_id = old.id;
  return new;
end;
$$;

create trigger enrolments_forget_deleted_account
  before update of user_id on public.enrolments
  for each row when (old.user_id is not null and new.user_id is null)
  execute function public.enrolments_forget_person();
-- An admin erases a customer by clearing the address (they have no account to
-- delete, or they asked us to).
create trigger enrolments_forget_erased
  before update of email on public.enrolments
  for each row when (old.email is not null and new.email is null)
  execute function public.enrolments_forget_person();

-- Takes in the rows of one list, cleaned by the API
-- (apps/api/src/modules/customers/rows.ts). Reading the same list again changes
-- nothing. p_list is the list, or null to make the list described by p_new
-- (source_id, programme_id, kind, name, sheet_id, sheet_tab, columns,
-- created_by). A sheet is always given whole, so a row that isn't there has
-- gone. With p_dry_run everything is undone at the end and only the counts come
-- back: what the admin sees before saying yes.
create function public.customer_rows_import(
  p_list uuid, p_new jsonb, p_rows jsonb, p_dry_run boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_list public.customer_lists;
  v_started timestamptz := clock_timestamp();
  v_row public.customer_list_rows;
  v_id uuid;
  v_changed integer;
  v_details jsonb;
  v_added integer := 0;
  v_updated integer := 0;
  v_unchanged integer := 0;
  v_duplicates integer := 0;
  v_problems integer := 0;
  v_missing integer := 0;
  v_result jsonb;
  r record;
begin
  if p_list is not null then
    select * into v_list from public.customer_lists where id = p_list for update;
    if not found then
      raise exception 'list_not_found' using errcode = 'P0002';
    end if;
  elsif p_new ->> 'kind' = 'upload' then
    insert into public.customer_lists (source_id, programme_id, kind, name, columns, created_by)
    values ((p_new ->> 'source_id')::uuid, p_new ->> 'programme_id', 'upload', p_new ->> 'name',
      p_new -> 'columns', (p_new ->> 'created_by')::uuid)
    on conflict (source_id, programme_id) where kind = 'upload'
      do update set columns = excluded.columns, is_active = true
    returning * into v_list;
  else
    insert into public.customer_lists
      (source_id, programme_id, kind, name, sheet_id, sheet_tab, columns, created_by)
    values ((p_new ->> 'source_id')::uuid, p_new ->> 'programme_id', 'google_sheet',
      p_new ->> 'name', p_new ->> 'sheet_id', p_new ->> 'sheet_tab', p_new -> 'columns',
      (p_new ->> 'created_by')::uuid)
    returning * into v_list;
  end if;
  -- Two lists of one programme at the same time could both add the same person.
  perform pg_advisory_xact_lock(hashtext('customers:' || v_list.programme_id));

  for r in
    select * from jsonb_to_recordset(p_rows) as x (
      key text, line integer, name text, email text, phone text, payment_ref text,
      paid_at timestamptz, problems text[], blocked boolean)
    order by x.line
  loop
    select * into v_row from public.customer_list_rows
      where list_id = v_list.id and row_key = r.key;

    if v_row.status in ('added', 'removed') then
      update public.customer_list_rows
        set line = r.line, last_seen_at = clock_timestamp(), missing_since = null,
          dismissed_at = case when problems = coalesce(r.problems, '{}') then dismissed_at end,
          problems = case when status = 'added' then coalesce(r.problems, '{}') else '{}' end
        where list_id = v_list.id and row_key = r.key;
      v_changed := 0;
      if v_row.status = 'added' and not coalesce(r.blocked, false) then
        -- The partner corrected a row: follow it until the customer has joined.
        update public.enrolments e
          set name = r.name, email = r.email, phone = r.phone, paid_at = r.paid_at
          where e.id = v_row.enrolment_id and e.status = 'open'
            and (e.name, e.email, e.phone, e.paid_at)
              is distinct from (r.name, r.email, r.phone, r.paid_at)
            and not exists (
              select 1 from public.enrolments o
              where o.programme_id = e.programme_id and o.email = r.email
                and o.id <> e.id and o.status <> 'cancelled');
        get diagnostics v_changed = row_count;
      end if;
      if v_changed > 0 then
        v_updated := v_updated + 1;
      else
        v_unchanged := v_unchanged + 1;
      end if;
      continue;
    end if;

    v_id := null;
    if not coalesce(r.blocked, false) then
      select e.id into v_id from public.enrolments e
        where e.programme_id = v_list.programme_id
          and ((e.email = r.email and e.status <> 'cancelled')
            or e.payment_ref = r.payment_ref)
        order by e.created_at
        limit 1;
    end if;
    v_details := jsonb_strip_nulls(jsonb_build_object(
      'name', r.name, 'email', r.email, 'phone', r.phone,
      'paymentRef', r.payment_ref, 'paidAt', r.paid_at));

    if coalesce(r.blocked, false) then
      v_problems := v_problems + 1;
      insert into public.customer_list_rows as t
        (list_id, row_key, line, status, problems, details, last_seen_at)
      values (v_list.id, r.key, r.line, 'problem', coalesce(r.problems, '{}'), v_details,
        clock_timestamp())
      on conflict (list_id, row_key) do update set line = excluded.line, status = 'problem',
        dismissed_at = case when t.status = 'problem' and t.problems = excluded.problems
          then t.dismissed_at end,
        problems = excluded.problems, details = excluded.details, enrolment_id = null,
        last_seen_at = excluded.last_seen_at, missing_since = null;
    elsif v_id is not null then
      v_duplicates := v_duplicates + 1;
      insert into public.customer_list_rows as t
        (list_id, row_key, line, status, problems, details, enrolment_id, last_seen_at)
      values (v_list.id, r.key, r.line, 'duplicate', coalesce(r.problems, '{}'), v_details, v_id,
        clock_timestamp())
      on conflict (list_id, row_key) do update set line = excluded.line, status = 'duplicate',
        dismissed_at = case when t.status = 'duplicate' then t.dismissed_at end,
        problems = excluded.problems, details = excluded.details,
        enrolment_id = excluded.enrolment_id, last_seen_at = excluded.last_seen_at,
        missing_since = null;
    else
      v_added := v_added + 1;
      insert into public.enrolments
        (programme_id, source_id, list_id, name, email, phone, payment_ref, paid_at)
      values (v_list.programme_id, v_list.source_id, v_list.id, r.name, r.email, r.phone,
        r.payment_ref, r.paid_at)
      returning id into v_id;
      insert into public.customer_list_rows as t
        (list_id, row_key, line, status, problems, enrolment_id, last_seen_at)
      values (v_list.id, r.key, r.line, 'added', coalesce(r.problems, '{}'), v_id,
        clock_timestamp())
      on conflict (list_id, row_key) do update set line = excluded.line, status = 'added',
        problems = excluded.problems, details = null, enrolment_id = excluded.enrolment_id,
        last_seen_at = excluded.last_seen_at, missing_since = null, dismissed_at = null;
    end if;
  end loop;

  if v_list.kind = 'google_sheet' then
    -- A problem that is no longer in the sheet was fixed or deleted there.
    delete from public.customer_list_rows
      where list_id = v_list.id and last_seen_at < v_started
        and status in ('problem', 'duplicate');
    update public.customer_list_rows
      set dismissed_at = case when missing_since is null then null else dismissed_at end,
        missing_since = coalesce(missing_since, now())
      where list_id = v_list.id and last_seen_at < v_started and status = 'added';
    get diagnostics v_missing = row_count;
  end if;

  update public.customer_lists
    set last_read_at = now(), last_status = 'ok', last_error = null
    where id = v_list.id;
  v_result := jsonb_build_object('list', v_list.id, 'added', v_added, 'updated', v_updated,
    'unchanged', v_unchanged, 'duplicates', v_duplicates, 'problems', v_problems,
    'missing', v_missing);
  if p_dry_run then
    raise exception using errcode = 'LX001', message = (v_result - 'list')::text;
  end if;
  return v_result;
exception
  when sqlstate 'LX001' then
    return sqlerrm::jsonb;
end;
$$;

-- Gives a place to the account that opened its personal link. The API has
-- checked the link's signature; the version says whether it is still the
-- current link. Opening it again with the same account is fine.
create function public.enrolment_join(p_enrolment uuid, p_version integer, p_user uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.enrolments;
begin
  select * into v_row from public.enrolments where id = p_enrolment for update;
  if not found or v_row.link_version <> p_version then
    return 'invalid';
  end if;
  if v_row.status = 'cancelled' then
    return 'ended';
  end if;
  if v_row.status = 'joined' then
    return case when v_row.user_id = p_user then 'joined' else 'used' end;
  end if;
  if exists (
    select 1 from public.enrolments
    where programme_id = v_row.programme_id and user_id = p_user and status = 'joined'
  ) then
    return 'already_in';
  end if;
  update public.enrolments
    set status = 'joined', user_id = p_user, joined_at = now()
    where id = p_enrolment;
  return 'joined';
end;
$$;

-- Counts one visit through a channel's short link. Returns whether the link
-- exists.
create function public.source_visit(p_slug text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select id into v_id from public.customer_sources where slug = p_slug and is_active;
  if not found then
    return false;
  end if;
  insert into public.customer_source_visits as v (source_id, day, visits)
  values (v_id, current_date, 1)
  on conflict (source_id, day) do update set visits = v.visits + 1;
  return true;
end;
$$;

-- What each source brought, for the admin page.
create function public.customer_source_totals()
returns table (source_id uuid, open integer, joined integer, cancelled integer,
  visits integer, accounts integer)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, e.open, e.joined, e.cancelled,
    (select coalesce(sum(v.visits), 0)::integer
      from public.customer_source_visits v where v.source_id = s.id),
    (select count(*)::integer from public.account_sources a where a.source_id = s.id)
  from public.customer_sources s
  cross join lateral (
    select (count(*) filter (where status = 'open'))::integer as open,
      (count(*) filter (where status = 'joined'))::integer as joined,
      (count(*) filter (where status = 'cancelled'))::integer as cancelled
    from public.enrolments where source_id = s.id
  ) e;
$$;

revoke all on function public.enrolments_forget_person() from public, anon, authenticated;
revoke all on function public.customer_rows_import(uuid, jsonb, jsonb, boolean)
  from public, anon, authenticated;
revoke all on function public.enrolment_join(uuid, integer, uuid) from public, anon, authenticated;
revoke all on function public.source_visit(text) from public, anon, authenticated;
revoke all on function public.customer_source_totals() from public, anon, authenticated;
grant execute on function public.customer_rows_import(uuid, jsonb, jsonb, boolean) to service_role;
grant execute on function public.enrolment_join(uuid, integer, uuid) to service_role;
grant execute on function public.source_visit(text) to service_role;
grant execute on function public.customer_source_totals() to service_role;

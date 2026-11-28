-- Recruiter companies (roadmap 4.1, ADR 0012): one company per work-email
-- domain, its recruiters, and invite links for colleagues. The Hyperlynx team
-- approves each company; approval makes it affiliated. apps/api writes these
-- tables (service role) after checking who may do what; recruiters read
-- their own company through row-level security.

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  website text not null check (char_length(website) between 1 and 300),
  -- The website's host, lowercase, without "www.".
  website_domain text not null check (website_domain ~ '^[a-z0-9.-]{1,253}$'),
  -- The work-email domain of the company's recruiters. One company per domain.
  email_domain text not null unique check (email_domain ~ '^[a-z0-9.-]{1,253}$'),
  -- The automatic check: does the email domain belong to the website's domain?
  -- A mismatch doesn't block anything; the admin queue flags it.
  domain_matches boolean not null,
  -- Headquarters, ISO 3166-1 alpha-2.
  country text check (country ~ '^[A-Z]{2}$'),
  about text check (char_length(about) <= 1000),
  -- A file in the public company-logos bucket.
  logo_path text check (char_length(logo_path) <= 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  -- Every approved company is affiliated (stored as a flag so it can become a
  -- paid tier later).
  is_affiliated boolean not null default false,
  -- Shown to the company's recruiters when the team rejects it.
  review_note text check (char_length(review_note) <= 500),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.companies is
  'Recruiters'' companies, one per work-email domain, approved by the Hyperlynx team (roadmap 4.1).';

create index companies_status on public.companies (status, created_at desc);

create trigger companies_touch_updated_at
  before update on public.companies
  for each row execute function public.touch_updated_at();

create table public.company_members (
  -- One company per person (owner decision 2026-11-29).
  user_id uuid primary key references auth.users (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  -- admin: manages the company and invites colleagues.
  company_role text not null default 'member' check (company_role in ('admin', 'member')),
  created_at timestamptz not null default now()
);

comment on table public.company_members is 'The recruiters of each company.';

create index company_members_company on public.company_members (company_id, created_at);

create table public.company_invites (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) between 3 and 320),
  -- SHA-256 (hex) of the token in the invite link; the token is never stored.
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null
);

comment on table public.company_invites is
  'Invite links for colleagues (copied and sent by the company admin until emails arrive in Phase 8).';

-- At most one open invite per person and company.
create unique index company_invites_open on public.company_invites (company_id, email)
  where accepted_at is null;

-- Only recruiter accounts can belong to a company.
create or replace function public.company_members_recruiters_only()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select role from public.profiles where id = new.user_id) is distinct from 'recruiter' then
    raise exception 'Only recruiter accounts can join a company' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger company_members_recruiters_only
  before insert or update of user_id on public.company_members
  for each row execute function public.company_members_recruiters_only();

-- A company with recruiters always keeps an admin: when the last admin leaves
-- (or deletes their account), the longest-standing colleague becomes admin.
create or replace function public.company_members_keep_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.company_role = 'admin' and not exists (
    select 1 from public.company_members
    where company_id = old.company_id and company_role = 'admin'
  ) then
    update public.company_members set company_role = 'admin'
    where user_id = (
      select user_id from public.company_members
      where company_id = old.company_id
      order by created_at, user_id
      limit 1
    );
  end if;
  return null;
end;
$$;

create trigger company_members_keep_admin
  after delete or update of company_role on public.company_members
  for each row execute function public.company_members_keep_admin();

-- The signed-in recruiter's company and role in it (for row-level security).
create or replace function public.my_company_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select company_id from public.company_members where user_id = (select auth.uid());
$$;

create or replace function public.my_company_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select company_role from public.company_members where user_id = (select auth.uid());
$$;

revoke execute on function public.my_company_id() from public, anon;
revoke execute on function public.my_company_role() from public, anon;
grant execute on function public.my_company_id() to authenticated;
grant execute on function public.my_company_role() to authenticated;
revoke execute on function public.company_members_recruiters_only() from public, anon, authenticated;
revoke execute on function public.company_members_keep_admin() from public, anon, authenticated;

-- Row-level security: recruiters read their own company and colleagues;
-- company admins also read the company's invites. Nobody writes through the
-- Data API: apps/api does, as the service role, after its checks.
alter table public.companies enable row level security;
alter table public.company_members enable row level security;
alter table public.company_invites enable row level security;

create policy "companies: members read their company"
  on public.companies for select to authenticated
  using (id = (select public.my_company_id()));

create policy "company_members: members read colleagues"
  on public.company_members for select to authenticated
  using (company_id = (select public.my_company_id()));

create policy "company_invites: company admins read invites"
  on public.company_invites for select to authenticated
  using (
    company_id = (select public.my_company_id())
    and (select public.my_company_role()) = 'admin'
  );

revoke all on public.companies, public.company_members, public.company_invites from anon;
revoke insert, update, delete, truncate on public.companies, public.company_members,
  public.company_invites from authenticated;

-- Creates a company and makes p_user its admin, in one step. If a company
-- with the same email domain exists but has no recruiters left (they all
-- deleted their accounts), p_user takes it over and it goes back to review.
-- Raises 'already_member' or 'domain_taken'. Called by apps/api only.
create or replace function public.company_create(
  p_user uuid,
  p_name text,
  p_website text,
  p_website_domain text,
  p_email_domain text,
  p_domain_matches boolean,
  p_country text,
  p_about text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  found_id uuid;
begin
  if exists (select 1 from public.company_members where user_id = p_user) then
    raise exception 'already_member';
  end if;

  select id into found_id from public.companies where email_domain = p_email_domain for update;
  if found_id is not null then
    if exists (select 1 from public.company_members where company_id = found_id) then
      raise exception 'domain_taken';
    end if;
    update public.companies set
      name = p_name, website = p_website, website_domain = p_website_domain,
      domain_matches = p_domain_matches, country = p_country, about = p_about,
      status = 'pending', is_affiliated = false, review_note = null,
      reviewed_at = null, reviewed_by = null, created_by = p_user
    where id = found_id;
  else
    insert into public.companies
      (name, website, website_domain, email_domain, domain_matches, country, about, created_by)
    values
      (p_name, p_website, p_website_domain, p_email_domain, p_domain_matches, p_country, p_about, p_user)
    returning id into found_id;
  end if;

  insert into public.company_members (user_id, company_id, company_role)
  values (p_user, found_id, 'admin');
  return found_id;
end;
$$;

-- Accepts an invite: the link's token must match, the invite must be open
-- and addressed to p_email. Raises 'invite_invalid', 'invite_other_email' or
-- 'already_member'. Called by apps/api only.
create or replace function public.company_invite_accept(
  p_user uuid,
  p_email text,
  p_token_hash text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  invite public.company_invites;
begin
  select * into invite from public.company_invites where token_hash = p_token_hash for update;
  if invite.id is null or invite.accepted_at is not null or invite.expires_at < now() then
    raise exception 'invite_invalid';
  end if;
  if invite.email <> lower(p_email) then
    raise exception 'invite_other_email';
  end if;
  if exists (select 1 from public.company_members where user_id = p_user) then
    raise exception 'already_member';
  end if;

  insert into public.company_members (user_id, company_id, company_role)
  values (p_user, invite.company_id, 'member');
  update public.company_invites set accepted_at = now(), accepted_by = p_user
  where id = invite.id;
  return invite.company_id;
end;
$$;

revoke execute on function public.company_create(uuid, text, text, text, text, boolean, text, text)
  from public, anon, authenticated;
revoke execute on function public.company_invite_accept(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.company_create(uuid, text, text, text, text, boolean, text, text)
  to service_role;
grant execute on function public.company_invite_accept(uuid, text, text) to service_role;

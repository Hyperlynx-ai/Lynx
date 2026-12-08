-- Candidate search index (chunk 6.1, ADR 0014).
--
-- One row per candidate who lets approved recruiters find them
-- (candidates.visible_to_recruiters) and finished onboarding. Triggers ask
-- for the row to be rebuilt when the profile, the consent or the CV changes,
-- and delete it the moment the candidate stops being visible. The indexer
-- (services/ai, `python -m lynx_ai.search index`, run by the jobs workflow)
-- reads the profile and the matching CV, never what the candidate told Lynx
-- in chat, and embeds them. Only candidates with a CV Lynx has read are
-- listed (owner, 2026-12-09).
--
-- The profile's own fields (roles, countries, level, visa) stay in
-- public.candidates and are joined live by the search (6.2), so they are
-- never stale here; this table holds what comes from the CV and the
-- embedding. Recruiters never read it directly: search goes through the API.

create table public.candidate_search (
  user_id uuid primary key references public.candidates (user_id) on delete cascade,
  -- Searchable: the indexer found a CV and embedded the document.
  listed boolean not null default false,
  -- From the matching CV (the version chosen in the CV editor, else the
  -- newest one that isn't tailored to a job).
  cv_version_id uuid,
  headline text check (char_length(headline) <= 200),
  -- Lower case, one entry per skill.
  skills text[] not null default '{}' check (cardinality(skills) <= 60),
  languages text[] not null default '{}' check (cardinality(languages) <= 20),
  -- Estimated from the CV's dates, overlapping jobs counted once.
  years_experience numeric(3, 1) check (years_experience between 0 and 60),
  -- What was embedded (as a passage) and its hash: re-embed only when it changes.
  document text check (char_length(document) <= 4000),
  document_hash text check (char_length(document_hash) <= 64),
  embedding extensions.halfvec(768),
  -- Set by the triggers when an input changes; cleared by the indexer.
  requested_at timestamptz,
  indexed_at timestamptz,
  last_error text check (char_length(last_error) <= 300),
  updated_at timestamptz not null default now(),
  constraint candidate_search_listed_needs_embedding
    check (not listed or (embedding is not null and cv_version_id is not null))
);

comment on table public.candidate_search is
  'Recruiter search index: one row per visible candidate, CV-derived fields and the embedding (6.1).';

create index candidate_search_requested on public.candidate_search (requested_at)
  where requested_at is not null;
create index candidate_search_skills on public.candidate_search using gin (skills);

create trigger candidate_search_touch_updated_at
  before update on public.candidate_search
  for each row execute function public.touch_updated_at();

alter table public.candidate_search enable row level security;
revoke all on public.candidate_search from anon, authenticated;
-- Candidates may see whether they are listed (not the document or the embedding).
grant select (user_id, listed, requested_at, indexed_at) on public.candidate_search
  to authenticated;
create policy "candidate_search: candidates read their own status"
  on public.candidate_search for select to authenticated
  using (user_id = (select auth.uid()));

-- Keep the index in step with the candidate's profile and consent.
create function public.candidate_search_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Not visible (or not onboarded): out of the index at once.
  if not new.visible_to_recruiters or new.onboarded_at is null then
    delete from public.candidate_search where user_id = new.user_id;
    return new;
  end if;
  if tg_op = 'UPDATE' and (
    new.target_roles, new.countries, new.current_location, new.experience_level,
    new.education_level, new.visa_status, new.matching_cv_version_id,
    old.visible_to_recruiters, old.onboarded_at is not null
  ) is not distinct from (
    old.target_roles, old.countries, old.current_location, old.experience_level,
    old.education_level, old.visa_status, old.matching_cv_version_id,
    true, true
  ) then
    return new;
  end if;
  insert into public.candidate_search (user_id, requested_at)
  values (new.user_id, now())
  on conflict (user_id) do update set requested_at = now();
  return new;
end;
$$;

revoke execute on function public.candidate_search_sync() from public, anon, authenticated;

create trigger candidates_candidate_search_sync
  after insert or update on public.candidates
  for each row execute function public.candidate_search_sync();

-- A new or deleted CV version: rebuild. Deleting the version the index was
-- built from unlists the candidate until the indexer has run again, so
-- nothing from a deleted CV stays searchable.
create function public.candidate_search_cv_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    update public.candidate_search
      set listed = false, cv_version_id = null, headline = null, skills = '{}',
          languages = '{}', years_experience = null, document = null,
          document_hash = null, embedding = null
      where user_id = old.user_id and cv_version_id = old.id;
    update public.candidate_search set requested_at = now() where user_id = old.user_id;
    return old;
  end if;
  update public.candidate_search set requested_at = now() where user_id = new.user_id;
  return new;
end;
$$;

revoke execute on function public.candidate_search_cv_changed() from public, anon, authenticated;

create trigger cv_versions_candidate_search
  after insert or delete on public.cv_versions
  for each row execute function public.candidate_search_cv_changed();

-- Everyone already visible goes into the index on the next run.
insert into public.candidate_search (user_id, requested_at)
select user_id, now() from public.candidates
where visible_to_recruiters and onboarded_at is not null
on conflict (user_id) do nothing;

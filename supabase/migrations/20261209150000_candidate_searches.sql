-- Recruiter candidate search (chunk 6.2, ADR 0014).
--
-- A recruiter's search is stored with its ranked results, so the results
-- page can be reloaded and Lynx's re-ranking (an AI call that takes a while)
-- can land after the first, fast ranking. Only the API (service role) runs
-- these functions, after checking the caller's company is approved; the
-- functions check it again. Everything about a candidate is read live: a
-- candidate who opts out or loses their CV disappears from stored searches.
-- Searches are deleted after 30 days (the daily index run).

create table public.candidate_searches (
  id uuid primary key default gen_random_uuid(),
  recruiter_id uuid not null references auth.users (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  -- "Find candidates for this job" (null for a free search).
  posting_id uuid references public.job_postings (id) on delete set null,
  query text not null check (char_length(query) <= 300),
  -- The filters the recruiter set, and those Lynx read from the query.
  filters jsonb not null default '{}'
    check (jsonb_typeof(filters) = 'object' and pg_column_size(filters) <= 4096),
  understood jsonb not null default '{}'
    check (jsonb_typeof(understood) = 'object' and pg_column_size(understood) <= 4096),
  -- Same recruiter, same query and filters within minutes: the stored search is reused.
  fingerprint text not null check (char_length(fingerprint) <= 64),
  -- Ranked by meaning (an embedding) or, when Lynx's search was unavailable, by keywords.
  semantic boolean not null,
  results integer not null default 0,
  rerank_started_at timestamptz,
  reranked_at timestamptz,
  rerank_error text check (char_length(rerank_error) <= 300),
  created_at timestamptz not null default now()
);

comment on table public.candidate_searches is
  'A recruiter''s candidate searches (6.2): kept 30 days, read through the API only.';

create index candidate_searches_recruiter_time
  on public.candidate_searches (recruiter_id, created_at desc);
create index candidate_searches_created on public.candidate_searches (created_at);

create table public.candidate_search_results (
  search_id uuid not null references public.candidate_searches (id) on delete cascade,
  candidate_id uuid not null references auth.users (id) on delete cascade,
  rank integer not null check (rank >= 1),
  -- How close the candidate's document is to the query (0-1, or a keyword rank).
  similarity real not null,
  -- Lynx's re-ranking: fit 0-100 and one line on why (null until it ran).
  fit smallint check (fit between 0 and 100),
  reason text check (char_length(reason) <= 300),
  primary key (search_id, candidate_id)
);

create index candidate_search_results_rank on public.candidate_search_results (search_id, rank);
create index candidate_search_results_candidate on public.candidate_search_results (candidate_id);

alter table public.candidate_searches enable row level security;
alter table public.candidate_search_results enable row level security;
revoke all on public.candidate_searches, public.candidate_search_results from anon, authenticated;

-- Is p_recruiter a member of the approved company p_company?
create function public.search_recruiter_ok(p_recruiter uuid, p_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.company_members m
    join public.companies c on c.id = m.company_id
    where m.user_id = p_recruiter and m.company_id = p_company and c.status = 'approved'
  );
$$;

-- The candidate's latest verification interview they share with recruiters
-- (5.4-5.6): its overall score and whether it gives "Lynx Verified" now. The
-- same rules as verifiedUntil() and toSharedInterview() in apps/api: 70 or
-- more (VERIFIED_MIN_SCORE), under 365 days old (VERIFIED_VALID_DAYS), not
-- held for review; upheld flags hide the interview altogether.
create function public.search_verification(p_candidate uuid)
returns table (score integer, verified boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select i.score::integer,
    i.score >= 70
      and i.ended_at > now() - interval '365 days'
      and not (i.integrity is not distinct from 'needs_review'
               and i.integrity_review is distinct from 'cleared')
  from public.interviews i
  where i.candidate_id = p_candidate and i.kind = 'verification' and i.status = 'completed'
    and i.score_status = 'done' and i.share_results and i.score is not null
    and i.ended_at is not null and i.integrity_review is distinct from 'upheld'
  order by i.ended_at desc
  limit 1;
$$;

-- Runs a search and stores its ranked results. p_embedding ranks by meaning;
-- without it, p_keywords (a websearch query) ranks by words; with neither,
-- the filters alone pick candidates (verified first, then most experienced).
-- Returns the new search's id.
create function public.candidate_search_run(
  p_recruiter uuid,
  p_company uuid,
  p_posting uuid,
  p_query text,
  p_filters jsonb,
  p_understood jsonb,
  p_fingerprint text,
  p_embedding extensions.halfvec,
  p_keywords text,
  p_countries text[],
  p_levels text[],
  p_min_years numeric,
  p_skills text[],
  p_verified_only boolean,
  p_min_score integer,
  p_limit integer default 50
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_count integer;
  v_words tsquery := case
    when p_embedding is null and nullif(trim(p_keywords), '') is not null
    then websearch_to_tsquery('english', p_keywords)
  end;
begin
  if not public.search_recruiter_ok(p_recruiter, p_company) then
    raise exception 'company_not_approved' using errcode = '42501';
  end if;

  insert into public.candidate_searches
    (recruiter_id, company_id, posting_id, query, filters, understood, fingerprint, semantic)
  values
    (p_recruiter, p_company, p_posting, p_query, coalesce(p_filters, '{}'),
     coalesce(p_understood, '{}'), p_fingerprint, p_embedding is not null)
  returning id into v_id;

  insert into public.candidate_search_results (search_id, candidate_id, rank, similarity)
  select v_id, r.user_id, row_number() over (order by r.score desc, r.user_id), r.similarity
  from (
    select cs.user_id,
      m.similarity,
      m.similarity + case when coalesce(v.verified, false) then 0.03 else 0 end
        + coalesce(cs.years_experience, 0) / 10000 as score
    from public.candidate_search cs
    join public.candidates c on c.user_id = cs.user_id
    left join lateral public.search_verification(cs.user_id) v on true
    cross join lateral (
      select case
        when p_embedding is not null then (1 - (cs.embedding operator(extensions.<=>) p_embedding))::real
        when v_words is not null
          then ts_rank(to_tsvector('english', coalesce(cs.document, '')), v_words)::real
        else 0::real
      end as similarity
    ) m
    where cs.listed and c.visible_to_recruiters and c.onboarded_at is not null
      and cs.user_id <> p_recruiter
      and (p_countries is null or c.countries && p_countries)
      and (p_levels is null or c.experience_level = any (p_levels))
      and (p_min_years is null or cs.years_experience >= p_min_years)
      and (p_skills is null or cs.skills @> p_skills)
      and (not coalesce(p_verified_only, false) or coalesce(v.verified, false))
      and (p_min_score is null or v.score >= p_min_score)
      and (v_words is null or to_tsvector('english', coalesce(cs.document, '')) @@ v_words)
    order by score desc, cs.user_id
    limit least(greatest(coalesce(p_limit, 50), 1), 100)
  ) r;

  get diagnostics v_count = row_count;
  update public.candidate_searches set results = v_count where id = v_id;
  return v_id;
end;
$$;

-- One page of a stored search, as recruiters see it: everything read live, so
-- candidates who stopped being visible are left out. Names are cut to the
-- first name and initial here (owner, 2026-12-09), so the full name never
-- leaves the database for a search.
create function public.candidate_search_page(p_search uuid, p_recruiter uuid)
returns table (
  candidate_id uuid,
  rank integer,
  similarity real,
  fit smallint,
  reason text,
  short_name text,
  headline text,
  target_roles text[],
  experience_level text,
  years_experience numeric,
  current_location text,
  countries text[],
  skills text[],
  verified boolean,
  score integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.candidate_id, r.rank, r.similarity, r.fit, r.reason,
    case
      when nullif(trim(p.full_name), '') is null then 'Candidate'
      when position(' ' in trim(p.full_name)) = 0 then trim(p.full_name)
      else split_part(trim(p.full_name), ' ', 1) || ' '
        || upper(left(regexp_replace(trim(p.full_name), '^.*\s', ''), 1)) || '.'
    end,
    cs.headline, c.target_roles, c.experience_level, cs.years_experience,
    c.current_location, c.countries, cs.skills,
    coalesce(v.verified, false), v.score
  from public.candidate_searches s
  join public.candidate_search_results r on r.search_id = s.id
  join public.candidate_search cs on cs.user_id = r.candidate_id and cs.listed
  join public.candidates c on c.user_id = r.candidate_id
    and c.visible_to_recruiters and c.onboarded_at is not null
  left join public.profiles p on p.id = r.candidate_id
  left join lateral public.search_verification(r.candidate_id) v on true
  where s.id = p_search and s.recruiter_id = p_recruiter
    and public.search_recruiter_ok(p_recruiter, s.company_id)
  order by r.rank;
$$;

-- The documents of a search's top results, for Lynx's re-ranking (the API
-- sends them to the AI without names; recruiters never get them).
create function public.candidate_search_documents(
  p_search uuid, p_recruiter uuid, p_limit integer
)
returns table (candidate_id uuid, rank integer, similarity real, document text)
language sql
stable
security definer
set search_path = ''
as $$
  select r.candidate_id, r.rank, r.similarity, cs.document
  from public.candidate_searches s
  join public.candidate_search_results r on r.search_id = s.id
  join public.candidate_search cs on cs.user_id = r.candidate_id and cs.listed
  join public.candidates c on c.user_id = r.candidate_id
    and c.visible_to_recruiters and c.onboarded_at is not null
  where s.id = p_search and s.recruiter_id = p_recruiter
    and public.search_recruiter_ok(p_recruiter, s.company_id)
  order by r.rank
  limit least(greatest(p_limit, 1), 30);
$$;

-- Claims a search for re-ranking: once, or again when a claim is stale.
create function public.candidate_search_claim_rerank(
  p_search uuid, p_recruiter uuid, p_stale_before timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.candidate_searches
    set rerank_started_at = now(), rerank_error = null
    where id = p_search and recruiter_id = p_recruiter and reranked_at is null
      and (rerank_started_at is null or rerank_started_at < p_stale_before);
  return found;
end;
$$;

-- Saves Lynx's re-ranking: [{candidate_id, rank, fit, reason}], or the error.
create function public.candidate_search_save_rerank(
  p_search uuid, p_items jsonb, p_error text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_error is not null then
    update public.candidate_searches
      set rerank_error = left(p_error, 300), reranked_at = now()
      where id = p_search;
    return;
  end if;
  update public.candidate_search_results r
    set rank = i.rank, fit = i.fit, reason = left(i.reason, 300)
    from jsonb_to_recordset(p_items) as i (candidate_id uuid, rank integer, fit smallint, reason text)
    where r.search_id = p_search and r.candidate_id = i.candidate_id;
  update public.candidate_searches set reranked_at = now() where id = p_search;
end;
$$;

revoke execute on function
  public.search_recruiter_ok(uuid, uuid),
  public.search_verification(uuid),
  public.candidate_search_run(uuid, uuid, uuid, text, jsonb, jsonb, text, extensions.halfvec,
    text, text[], text[], numeric, text[], boolean, integer, integer),
  public.candidate_search_page(uuid, uuid),
  public.candidate_search_documents(uuid, uuid, integer),
  public.candidate_search_claim_rerank(uuid, uuid, timestamptz),
  public.candidate_search_save_rerank(uuid, jsonb, text)
from public, anon, authenticated;

grant execute on function
  public.candidate_search_run(uuid, uuid, uuid, text, jsonb, jsonb, text, extensions.halfvec,
    text, text[], text[], numeric, text[], boolean, integer, integer),
  public.candidate_search_page(uuid, uuid),
  public.candidate_search_documents(uuid, uuid, integer),
  public.candidate_search_claim_rerank(uuid, uuid, timestamptz),
  public.candidate_search_save_rerank(uuid, jsonb, text)
to service_role;

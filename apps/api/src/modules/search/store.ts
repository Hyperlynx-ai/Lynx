import type { SupabaseClient } from "@supabase/supabase-js"

/**
 * Recruiters' candidate searches (chunk 6.2). The admin client calls the
 * database's search functions, which check again that the recruiter belongs
 * to an approved company; routes check it first.
 */

export type SearchRow = {
  id: string
  recruiter_id: string
  company_id: string
  posting_id: string | null
  query: string
  filters: Record<string, unknown>
  understood: Record<string, unknown>
  fingerprint: string
  semantic: boolean
  results: number
  rerank_started_at: string | null
  reranked_at: string | null
  rerank_error: string | null
  created_at: string
}

export type ResultRow = {
  candidate_id: string
  rank: number
  similarity: number
  fit: number | null
  reason: string | null
  short_name: string
  headline: string | null
  target_roles: string[] | null
  experience_level: string | null
  years_experience: number | string | null
  current_location: string | null
  countries: string[] | null
  skills: string[] | null
  verified: boolean
  score: number | null
}

export type DocumentRow = { candidate_id: string; rank: number; document: string }

export type RunParams = {
  recruiterId: string
  companyId: string
  postingId: string | null
  query: string
  filters: Record<string, unknown>
  understood: Record<string, unknown>
  fingerprint: string
  /** pgvector text form, "[0.1,0.2,...]". */
  embedding: string | null
  keywords: string | null
  countries: string[] | null
  levels: string[] | null
  minYears: number | null
  skills: string[] | null
  verifiedOnly: boolean
  minScore: number | null
  limit: number
}

export type RerankSave = {
  candidate_id: string
  rank: number
  fit: number | null
  reason: string | null
}

export interface SearchStore {
  /** The recruiter's search with this fingerprint made after `since`, if any. */
  recent(recruiterId: string, fingerprint: string, since: string): Promise<SearchRow | null>
  /** Runs the search and stores its results; returns the new search. */
  run(params: RunParams): Promise<SearchRow>
  get(id: string, recruiterId: string): Promise<SearchRow | null>
  /** The results as the recruiter sees them, read live. */
  results(id: string, recruiterId: string): Promise<ResultRow[]>
  /** The top results' search documents, for Lynx's re-ranking. */
  documents(id: string, recruiterId: string, limit: number): Promise<DocumentRow[]>
  claimRerank(id: string, recruiterId: string, staleBefore: string): Promise<boolean>
  saveRerank(id: string, items: RerankSave[] | null, error: string | null): Promise<void>
}

const COLUMNS =
  "id, recruiter_id, company_id, posting_id, query, filters, understood, fingerprint, semantic, results, rerank_started_at, reranked_at, rerank_error, created_at"

export function createSupabaseSearchStore(db: SupabaseClient): SearchStore {
  const one = async (id: string, recruiterId: string) => {
    const { data, error } = await db
      .from("candidate_searches")
      .select(COLUMNS)
      .eq("id", id)
      .eq("recruiter_id", recruiterId)
      .maybeSingle()
    if (error) throw error
    return (data as SearchRow | null) ?? null
  }

  return {
    async recent(recruiterId, fingerprint, since) {
      const { data, error } = await db
        .from("candidate_searches")
        .select(COLUMNS)
        .eq("recruiter_id", recruiterId)
        .eq("fingerprint", fingerprint)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw error
      return (data as SearchRow | null) ?? null
    },

    async run(p) {
      const { data, error } = await db.rpc("candidate_search_run", {
        p_recruiter: p.recruiterId,
        p_company: p.companyId,
        p_posting: p.postingId,
        p_query: p.query,
        p_filters: p.filters,
        p_understood: p.understood,
        p_fingerprint: p.fingerprint,
        p_embedding: p.embedding,
        p_keywords: p.keywords,
        p_countries: p.countries,
        p_levels: p.levels,
        p_min_years: p.minYears,
        p_skills: p.skills,
        p_verified_only: p.verifiedOnly,
        p_min_score: p.minScore,
        p_limit: p.limit,
      })
      if (error) throw error
      const row = await one(data as string, p.recruiterId)
      if (!row) throw new Error("search not stored")
      return row
    },

    get: one,

    async results(id, recruiterId) {
      const { data, error } = await db.rpc("candidate_search_page", {
        p_search: id,
        p_recruiter: recruiterId,
      })
      if (error) throw error
      return (data ?? []) as ResultRow[]
    },

    async documents(id, recruiterId, limit) {
      const { data, error } = await db.rpc("candidate_search_documents", {
        p_search: id,
        p_recruiter: recruiterId,
        p_limit: limit,
      })
      if (error) throw error
      return (data ?? []) as DocumentRow[]
    },

    async claimRerank(id, recruiterId, staleBefore) {
      const { data, error } = await db.rpc("candidate_search_claim_rerank", {
        p_search: id,
        p_recruiter: recruiterId,
        p_stale_before: staleBefore,
      })
      if (error) throw error
      return data === true
    },

    async saveRerank(id, items, failure) {
      const { error } = await db.rpc("candidate_search_save_rerank", {
        p_search: id,
        p_items: items ?? [],
        p_error: failure,
      })
      if (error) throw error
    },
  }
}

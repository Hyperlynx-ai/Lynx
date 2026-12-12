import { createHash } from "node:crypto"

import type { FastifyBaseLogger } from "fastify"
import { z } from "zod"

import {
  keywordQuery,
  type RerankState,
  SEARCH_RESULTS,
  SearchInput,
  searchKey,
  SearchUnderstood,
  type SearchView,
  type CandidateResult,
} from "../../shared/search.js"
import { AiError, AiUsage, type AiClient } from "../ai/client.js"
import type { PostingStore } from "../postings/store.js"
import type { ResultRow, SearchRow, SearchStore } from "./store.js"

/**
 * Running a candidate search (6.2, ADR 0014), for the search page and for
 * Lynx's chat (7.4): both count in the same daily limit and reuse the same
 * stored searches. The caller checks that the company is approved.
 */

/** The same search again within this time reuses the stored one (no new AI calls). */
export const SEARCH_REUSE_MS = 15 * 60 * 1000
/** A re-ranking claimed longer ago than this may be claimed again. */
export const RERANK_STALE_MS = 4 * 60 * 1000
/** Skill chips on a result card. */
const CARD_SKILLS = 8

const QueryReply = z.object({
  text: z.string(),
  countries: z.array(z.string()),
  min_years: z.number().nullable(),
  verified_only: z.boolean(),
  ignored: z.array(z.string()),
  embedding: z.array(z.number()).length(768).nullable(),
  usage: AiUsage,
})

const toResult = (row: ResultRow): CandidateResult => ({
  candidateId: row.candidate_id,
  rank: row.rank,
  shortName: row.short_name,
  headline: row.headline,
  targetRoles: row.target_roles ?? [],
  experienceLevel: row.experience_level,
  yearsExperience: row.years_experience === null ? null : Number(row.years_experience),
  location: row.current_location,
  countries: row.countries ?? [],
  skills: (row.skills ?? []).slice(0, CARD_SKILLS),
  verified: row.verified,
  score: row.score,
  fit: row.fit,
  reason: row.reason,
})

export function rerankState(row: SearchRow, now = Date.now()): RerankState {
  if (row.reranked_at) return row.rerank_error ? "unavailable" : "done"
  const understood = SearchUnderstood.safeParse(row.understood)
  // Nothing to judge against: no results, words Lynx couldn't read, or no words and no job.
  if (row.results === 0 || !understood.success) return "none"
  if (!understood.data.text && !row.posting_id) return "none"
  const started = row.rerank_started_at ? Date.parse(row.rerank_started_at) : null
  return started !== null && now - started < RERANK_STALE_MS ? "running" : "waiting"
}

/** A stored search with its results, read live (who opted out since is gone). */
export async function searchView(
  row: SearchRow,
  searches: SearchStore,
  postings: PostingStore
): Promise<z.infer<typeof SearchView>> {
  const input = SearchInput.safeParse(row.filters)
  const understood = SearchUnderstood.safeParse(row.understood)
  const posting = row.posting_id ? await postings.get(row.company_id, row.posting_id) : null
  const results = await searches.results(row.id, row.recruiter_id)
  return {
    id: row.id,
    input: input.success ? input.data : SearchInput.parse({ query: row.query }),
    understood: understood.success ? understood.data : null,
    semantic: row.semantic,
    rerank: rerankState(row),
    rerankError: row.rerank_error,
    job: posting ? { id: posting.id, title: posting.title } : null,
    candidates: results.map(toResult),
    createdAt: row.created_at,
  }
}

export type SearchDeps = {
  searches: SearchStore
  postings: PostingStore
  aiClient: AiClient | undefined
  log: FastifyBaseLogger
}

/** Runs (or reuses) the recruiter's search; null when its job isn't the company's. */
export async function runSearch(
  deps: SearchDeps,
  { userId, companyId }: { userId: string; companyId: string },
  input: SearchInput
): Promise<SearchRow | null> {
  if (input.postingId && !(await deps.postings.get(companyId, input.postingId))) return null
  const fingerprint = createHash("sha256").update(searchKey(input)).digest("hex")
  const since = new Date(Date.now() - SEARCH_REUSE_MS).toISOString()
  const stored = await deps.searches.recent(userId, fingerprint, since)
  if (stored) return stored

  // Lynx reads the words; without it, the words are matched as keywords.
  let understood: z.infer<typeof SearchUnderstood> | null = null
  let embedding: number[] | null = null
  if (!input.query) {
    understood = { text: "", countries: [], minYears: null, verifiedOnly: false, ignored: [] }
  } else if (deps.aiClient) {
    try {
      const read = await deps.aiClient.call(
        "candidate_query",
        "/v1/search/query",
        { query: input.query },
        userId,
        QueryReply
      )
      understood = {
        text: read.text,
        countries: read.countries,
        minYears: read.min_years,
        verifiedOnly: read.verified_only,
        ignored: read.ignored,
      }
      embedding = read.embedding
    } catch (error) {
      if (!(error instanceof AiError) && !(error instanceof z.ZodError)) throw error
      deps.log.warn(
        { code: error instanceof AiError ? error.code : "bad_reply" },
        "search query not read"
      )
    }
  }

  const countries = [...new Set([...input.countries, ...(understood?.countries ?? [])])]
  const minYears = Math.max(input.minYears ?? 0, understood?.minYears ?? 0) || null
  const words = understood ? understood.text : input.query
  return deps.searches.run({
    recruiterId: userId,
    companyId,
    postingId: input.postingId,
    query: input.query,
    filters: input,
    understood: understood ?? {},
    fingerprint,
    embedding: embedding ? `[${embedding.join(",")}]` : null,
    keywords: embedding ? null : keywordQuery(words) || null,
    countries: countries.length ? countries : null,
    levels: input.levels.length ? input.levels : null,
    minYears,
    skills: input.skills.length ? [...new Set(input.skills.map((s) => s.toLowerCase()))] : null,
    verifiedOnly: input.verifiedOnly || (understood?.verifiedOnly ?? false),
    minScore: input.minScore,
    limit: SEARCH_RESULTS,
  })
}

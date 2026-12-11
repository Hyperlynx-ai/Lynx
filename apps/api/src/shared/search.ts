// GENERATED from packages/shared/src/search.ts by scripts/shared-sync.mjs.
// Do not edit: change the original and run `pnpm shared:sync`.

import { z } from "zod"

import { CountryCode, ExperienceLevel } from "./candidate.js"

/**
 * Recruiter candidate search (chunk 6.2, ADR 0014): what a recruiter searches
 * with, what Lynx read from the words, and one result as recruiters see it.
 */

export const SEARCH_QUERY_MAX = 300
/** Results a search keeps (the database caps it at 100). */
export const SEARCH_RESULTS = 50
/** Searches are deleted after this many days (the daily index run). */
export const SEARCH_KEEP_DAYS = 30

/** A search: words, filters set on the form, and the job it is for (optional). */
export const SearchInput = z.object({
  query: z.string().trim().max(SEARCH_QUERY_MAX).default(""),
  countries: z.array(CountryCode).max(10).default([]),
  levels: z.array(ExperienceLevel).max(6).default([]),
  minYears: z.number().int().min(0).max(50).nullable().default(null),
  skills: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
  verifiedOnly: z.boolean().default(false),
  /** Lowest Lynx interview score (shared verification interviews only). */
  minScore: z.number().int().min(0).max(100).nullable().default(null),
  postingId: z.uuid().nullable().default(null),
})
export type SearchInput = z.infer<typeof SearchInput>

/** What Lynx read from the words (services/ai read_query). */
export const SearchUnderstood = z.object({
  /** The words the search matched on, after places, years and protected words came out. */
  text: z.string(),
  countries: z.array(z.string()),
  minYears: z.number().nullable(),
  verifiedOnly: z.boolean(),
  /** Words left out because a search may not use them (policy AI-05). */
  ignored: z.array(z.string()),
})
export type SearchUnderstood = z.infer<typeof SearchUnderstood>

/**
 * Lynx's second look at the top results:
 * waiting (the page should ask for it), running, done, unavailable (failed or
 * the daily limit), or none (nothing to re-rank).
 */
export const RerankState = z.enum(["waiting", "running", "done", "unavailable", "none"])
export type RerankState = z.infer<typeof RerankState>

/** One candidate in the results: no full name, no contact details (owner, 2026-12-09). */
export const CandidateResult = z.object({
  candidateId: z.string(),
  rank: z.number(),
  /** First name and initial ("Nia C."). */
  shortName: z.string(),
  headline: z.string().nullable(),
  targetRoles: z.array(z.string()),
  experienceLevel: z.string().nullable(),
  yearsExperience: z.number().nullable(),
  location: z.string().nullable(),
  countries: z.array(z.string()),
  skills: z.array(z.string()),
  verified: z.boolean(),
  /** Their latest shared verification interview's score. */
  score: z.number().nullable(),
  /** Lynx's fit (0-100) and why, once re-ranked. */
  fit: z.number().nullable(),
  reason: z.string().nullable(),
})
export type CandidateResult = z.infer<typeof CandidateResult>

export const SearchView = z.object({
  id: z.string(),
  input: SearchInput,
  /** Null when Lynx couldn't read the words: the search matched keywords. */
  understood: SearchUnderstood.nullable(),
  /** Ranked by meaning (true) or by keywords (false). */
  semantic: z.boolean(),
  rerank: RerankState,
  /** Why Lynx's ranking is unavailable: daily_limit, failed or not_configured. */
  rerankError: z.string().nullable(),
  job: z.object({ id: z.string(), title: z.string() }).nullable(),
  candidates: z.array(CandidateResult),
  createdAt: z.string(),
})
export type SearchView = z.infer<typeof SearchView>

/**
 * Full profiles (chunk 6.3, ADR 0014): a recruiter may open this many
 * different candidates in any 24 hours (owner, 2026-12-09). Reopening one
 * already opened in that time is free; applicants to their company never count.
 */
export const PROFILE_VIEWS_PER_DAY = 50
/** Invitations to apply a recruiter may send in any 24 hours. */
export const INVITES_PER_DAY = 50
/** Shortlists a company may keep, and candidates per shortlist. */
export const SHORTLISTS_MAX = 100
export const SHORTLIST_CANDIDATES_MAX = 200

export const ShortlistInput = z.object({ name: z.string().trim().min(1).max(80) })
export type ShortlistInput = z.infer<typeof ShortlistInput>

/** Lynx's fit as a label: strong 80+, good 60-79, partial 40-59, else none. */
export function fitLabel(fit: number | null): "strong" | "good" | "partial" | null {
  if (fit === null) return null
  if (fit >= 80) return "strong"
  if (fit >= 60) return "good"
  if (fit >= 40) return "partial"
  return null
}

/**
 * Words for a keyword search (websearch syntax), when Lynx couldn't read the
 * query: letters, digits and + # . only; any word may match ("react or sql").
 */
export function keywordQuery(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#.]+/gu, " ")
    .split(" ")
    .map((w) => w.replace(/^\.+|\.+$/g, ""))
    .filter((w) => w.length > 1 && !["or", "and", "not"].includes(w))
  return [...new Set(words)].slice(0, 12).join(" or ")
}

/** The search's identity, for reusing a stored one: same words and filters. */
export function searchKey(input: SearchInput): string {
  const sorted = (values: string[]) => [...new Set(values)].sort()
  return JSON.stringify({
    q: input.query.toLowerCase().replace(/\s+/g, " ").trim(),
    c: sorted(input.countries),
    l: sorted(input.levels),
    y: input.minYears,
    s: sorted(input.skills.map((s) => s.toLowerCase())),
    v: input.verifiedOnly,
    m: input.minScore,
    p: input.postingId,
  })
}

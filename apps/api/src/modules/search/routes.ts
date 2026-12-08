import { createHash } from "node:crypto"

import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import {
  keywordQuery,
  RerankState,
  SEARCH_RESULTS,
  SearchInput,
  searchKey,
  SearchUnderstood,
  SearchView,
  type CandidateResult,
} from "../../shared/search.js"
import { AiError, AiUsage, type AiClient } from "../ai/client.js"
import type { PostingStore } from "../postings/store.js"
import type { RecruiterStore } from "../recruiters/store.js"
import type { ResultRow, SearchRow, SearchStore } from "./store.js"

const ErrorResponse = z.object({ error: z.string() })

/** The same search again within this time reuses the stored one (no new AI calls). */
export const SEARCH_REUSE_MS = 15 * 60 * 1000
/** A re-ranking claimed longer ago than this may be claimed again. */
export const RERANK_STALE_MS = 4 * 60 * 1000
/** How many top results Lynx re-ranks. */
export const RERANK_TOP = 20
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

const RerankReply = z.object({
  items: z.array(
    z.object({ candidate: z.number(), fit: z.number().min(0).max(100), reason: z.string() })
  ),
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

/**
 * New ranks for the re-ranked top results: Lynx's fit first (ties and
 * candidates it skipped keep their order), reusing the same rank numbers so
 * the rest of the list stays where it was.
 */
export function rerankOrder(
  documents: { candidate_id: string; rank: number }[],
  verdicts: Map<number, { fit: number; reason: string }>
) {
  const ranks = documents.map((d) => d.rank).sort((a, b) => a - b)
  const judged = documents.map((d, i) => ({ ...d, verdict: verdicts.get(i + 1) ?? null }))
  judged.sort((a, b) => (b.verdict?.fit ?? -1) - (a.verdict?.fit ?? -1) || a.rank - b.rank)
  return judged.map((d, i) => ({
    candidate_id: d.candidate_id,
    rank: ranks[i]!,
    fit: d.verdict ? Math.round(d.verdict.fit) : null,
    reason: d.verdict ? d.verdict.reason.slice(0, 300) : null,
  }))
}

type SearchRoutesOptions = {
  requireUser: preHandlerHookHandler
  requireRecruiter: preHandlerHookHandler
  recruiterStore: RecruiterStore | undefined
  postingStore: PostingStore | undefined
  searchStore: SearchStore | undefined
  aiClient: AiClient | undefined
}

/** Recruiters search for candidates (chunk 6.2, ADR 0014). */
export const searchRoutes: FastifyPluginAsyncZod<SearchRoutesOptions> = async (
  app,
  { requireUser, requireRecruiter, recruiterStore, postingStore, searchStore, aiClient }
) => {
  const preHandler = [requireUser, requireRecruiter]
  const doc = { tags: ["recruiter"], security: [{ bearer: [] }] }
  const responses = {
    200: z.object({ search: SearchView }),
    403: ErrorResponse,
    404: ErrorResponse,
    503: ErrorResponse,
  }

  /** Searching is for members of approved companies only. */
  async function approvedOr(request: FastifyRequest, reply: FastifyReply) {
    if (!recruiterStore || !postingStore || !searchStore) {
      void reply.code(503).send({ error: "database_not_configured" })
      return null
    }
    const membership = await recruiterStore.membership(request.user!.id)
    const company = membership ? await recruiterStore.company(membership.company_id) : null
    if (!company) {
      void reply.code(404).send({ error: "no_company" })
      return null
    }
    if (company.status !== "approved") {
      void reply.code(403).send({ error: "company_not_approved" })
      return null
    }
    return { company, postings: postingStore, searches: searchStore }
  }

  async function view(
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

  app.post(
    "/recruiter/searches",
    {
      preHandler,
      schema: {
        ...doc,
        summary:
          "Search for candidates who opted in (6.2). The same search within 15 minutes returns the stored one",
        body: SearchInput,
        response: responses,
      },
    },
    async (request, reply) => {
      const ctx = await approvedOr(request, reply)
      if (!ctx) return reply
      const userId = request.user!.id
      const input = request.body
      if (input.postingId && !(await ctx.postings.get(ctx.company.id, input.postingId))) {
        return reply.code(404).send({ error: "job_not_found" })
      }

      const fingerprint = createHash("sha256").update(searchKey(input)).digest("hex")
      const since = new Date(Date.now() - SEARCH_REUSE_MS).toISOString()
      const stored = await ctx.searches.recent(userId, fingerprint, since)
      if (stored) return { search: await view(stored, ctx.searches, ctx.postings) }

      // Lynx reads the words; without it, the words are matched as keywords.
      let understood: z.infer<typeof SearchUnderstood> | null = null
      let embedding: number[] | null = null
      if (!input.query) {
        understood = { text: "", countries: [], minYears: null, verifiedOnly: false, ignored: [] }
      } else if (aiClient) {
        try {
          const read = await aiClient.call(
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
          request.log.warn(
            { code: error instanceof AiError ? error.code : "bad_reply" },
            "search query not read"
          )
        }
      }

      const countries = [...new Set([...input.countries, ...(understood?.countries ?? [])])]
      const minYears = Math.max(input.minYears ?? 0, understood?.minYears ?? 0) || null
      const words = understood ? understood.text : input.query
      const row = await ctx.searches.run({
        recruiterId: userId,
        companyId: ctx.company.id,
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
      return { search: await view(row, ctx.searches, ctx.postings) }
    }
  )

  app.get(
    "/recruiter/searches/:id",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "One of the recruiter's searches with its results, read live",
        params: z.object({ id: z.uuid() }),
        response: responses,
      },
    },
    async (request, reply) => {
      const ctx = await approvedOr(request, reply)
      if (!ctx) return reply
      const row = await ctx.searches.get(request.params.id, request.user!.id)
      if (!row) return reply.code(404).send({ error: "not_found" })
      return { search: await view(row, ctx.searches, ctx.postings) }
    }
  )

  app.post(
    "/recruiter/searches/:id/rerank",
    {
      preHandler,
      schema: {
        ...doc,
        summary:
          "Lynx's second look at the top 20 results: a fit and one line on why (6.2). Runs once; the results page calls it",
        params: z.object({ id: z.uuid() }),
        response: { ...responses, 409: ErrorResponse },
      },
    },
    async (request, reply) => {
      const ctx = await approvedOr(request, reply)
      if (!ctx) return reply
      const userId = request.user!.id
      const row = await ctx.searches.get(request.params.id, userId)
      if (!row) return reply.code(404).send({ error: "not_found" })
      const state = rerankState(row)
      if (state === "running") return reply.code(409).send({ error: "rerank_in_progress" })
      if (state !== "waiting") return { search: await view(row, ctx.searches, ctx.postings) }

      const staleBefore = new Date(Date.now() - RERANK_STALE_MS).toISOString()
      if (!(await ctx.searches.claimRerank(row.id, userId, staleBefore))) {
        return reply.code(409).send({ error: "rerank_in_progress" })
      }
      const finish = async (
        items: Parameters<SearchStore["saveRerank"]>[1],
        failure: string | null
      ) => {
        await ctx.searches.saveRerank(row.id, items, failure)
        const saved = await ctx.searches.get(row.id, userId)
        return { search: await view(saved!, ctx.searches, ctx.postings) }
      }

      const documents = await ctx.searches.documents(row.id, userId, RERANK_TOP)
      if (!documents.length) return finish([], null)
      if (!aiClient) return finish(null, "not_configured")
      const posting = row.posting_id ? await ctx.postings.get(ctx.company.id, row.posting_id) : null
      try {
        const answer = await aiClient.call(
          "candidate_rerank",
          "/v1/search/rerank",
          {
            query: SearchUnderstood.parse(row.understood).text,
            job: posting
              ? { title: posting.title, description: posting.description.slice(0, 6000) }
              : null,
            candidates: documents.map((d) => d.document),
          },
          userId,
          RerankReply
        )
        const verdicts = new Map(answer.items.map((i) => [i.candidate, i]))
        return finish(rerankOrder(documents, verdicts), null)
      } catch (error) {
        if (error instanceof AiError) {
          return finish(null, error.code === "capped" ? "daily_limit" : error.code)
        }
        if (error instanceof z.ZodError) return finish(null, "failed")
        throw error
      }
    }
  )
}

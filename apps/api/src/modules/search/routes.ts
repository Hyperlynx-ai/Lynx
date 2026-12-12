import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import { SearchInput, SearchUnderstood, SearchView } from "../../shared/search.js"
import { AiError, AiUsage, type AiClient } from "../ai/client.js"
import type { PostingStore } from "../postings/store.js"
import type { RecruiterStore } from "../recruiters/store.js"
import { RERANK_STALE_MS, rerankState, runSearch, searchView } from "./run.js"
import type { SearchStore } from "./store.js"

const ErrorResponse = z.object({ error: z.string() })

/** How many top results Lynx re-ranks. */
export const RERANK_TOP = 20
const RerankReply = z.object({
  items: z.array(
    z.object({ candidate: z.number(), fit: z.number().min(0).max(100), reason: z.string() })
  ),
  usage: AiUsage,
})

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
      const row = await runSearch(
        { ...ctx, aiClient, log: request.log },
        { userId, companyId: ctx.company.id },
        request.body
      )
      if (!row) return reply.code(404).send({ error: "job_not_found" })
      return { search: await searchView(row, ctx.searches, ctx.postings) }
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
      return { search: await searchView(row, ctx.searches, ctx.postings) }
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
      if (state !== "waiting") return { search: await searchView(row, ctx.searches, ctx.postings) }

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
        return { search: await searchView(saved!, ctx.searches, ctx.postings) }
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

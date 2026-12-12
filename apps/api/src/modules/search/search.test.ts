import { beforeAll, describe, expect, it, vi } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import { CANDIDATE, fakeAdmin, testAuth, usage } from "../../testing/helpers.js"
import { memoryPostings } from "../../testing/postings.js"
import { memoryRecruiters } from "../../testing/recruiters.js"
import { memorySearches, poolCandidate } from "../../testing/search.js"
import { AiError, type AiClient } from "../ai/client.js"
import { rerankOrder } from "./routes.js"
import { rerankState } from "./run.js"
import type { SearchRow } from "./store.js"

const ADA = "a0000000-0000-4000-8000-000000000001"
const CY = "a0000000-0000-4000-8000-000000000003"
const PEOPLE = {
  [ADA]: { full_name: "Ada Lovelace", email: "ada@acme.example" },
  [CY]: { full_name: "Cy Ng", email: "cy@other.example" },
}
const ROLES = { [ADA]: "recruiter", [CY]: "recruiter", [CANDIDATE]: "candidate" }

const READ = {
  text: "React developer",
  countries: ["AE"],
  min_years: 3,
  verified_only: false,
  ignored: ["young"],
  embedding: Array.from({ length: 768 }, () => 0.01),
  usage: usage("candidate_query"),
}

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

type Call = (task: string, path: string, body: unknown) => Promise<unknown>

async function setup(options: { approved?: boolean; call?: Call } = {}) {
  const recruiters = memoryRecruiters(PEOPLE)
  const postings = memoryPostings()
  const searches = memorySearches([poolCandidate(1), poolCandidate(2), poolCandidate(3)])
  const call = vi.fn(
    options.call ??
      (async (task: string, _path: string, body: unknown) => {
        if (task === "candidate_query") return READ
        const count = (body as { candidates: string[] }).candidates.length
        return {
          // Lynx likes the last candidate best and skips the first.
          items: Array.from({ length: count - 1 }, (_, i) => ({
            candidate: i + 2,
            fit: 50 + i * 30,
            reason: `Reason ${i + 2}`,
          })),
          usage: usage("candidate_rerank"),
        }
      })
  )
  const app = await buildApp(readEnv({ NODE_ENV: "test", AI_SERVICE_URL: "http://ai.test" }), {
    verifyToken: auth.verifyToken,
    supabaseAdmin: fakeAdmin(ROLES),
    recruiterStore: recruiters.store,
    postingStore: postings.store,
    searchStore: searches.store,
    aiClient: { usedToday: async () => 0, call } as unknown as AiClient,
  })
  const as = async (id: string) =>
    auth.bearer(id, { email: PEOPLE[id as keyof typeof PEOPLE].email })
  await app.inject({
    method: "POST",
    url: "/recruiter/company",
    headers: await as(ADA),
    payload: { name: "Acme", website: "acme.example", country: "AE", about: "We move boxes." },
  })
  const companyId = [...recruiters.companies.values()][0]!.id
  if (options.approved !== false) recruiters.companies.get(companyId)!.status = "approved"
  const search = async (payload: Record<string, unknown>, who = ADA) =>
    app.inject({ method: "POST", url: "/recruiter/searches", headers: await as(who), payload })
  const rerank = async (id: string, who = ADA) =>
    app.inject({ method: "POST", url: `/recruiter/searches/${id}/rerank`, headers: await as(who) })
  return { app, as, call, companyId, postings, searches, search, rerank }
}

describe("candidate search", () => {
  it("reads the words, ranks by meaning and shows short names only", async () => {
    const { search, searches, call } = await setup()
    const res = await search({ query: "young React developer in Dubai, 3+ years", levels: ["mid"] })

    expect(res.statusCode).toBe(200)
    const view = res.json().search
    expect(view).toMatchObject({
      semantic: true,
      understood: { text: "React developer", countries: ["AE"], minYears: 3, ignored: ["young"] },
      rerank: "waiting",
      job: null,
      input: { query: "young React developer in Dubai, 3+ years", levels: ["mid"] },
    })
    expect(view.candidates).toHaveLength(3)
    expect(view.candidates[0]).toEqual({
      candidateId: poolCandidate(1).candidate_id,
      rank: 1,
      shortName: "Person 1.",
      headline: "Frontend Developer",
      targetRoles: ["Frontend Developer"],
      experienceLevel: "mid",
      yearsExperience: 4.5,
      location: "Dubai",
      countries: ["AE"],
      skills: ["react", "typescript", "css", "next.js", "graphql", "jest", "vite", "html"],
      verified: false,
      score: null,
      fit: null,
      reason: null,
    })
    expect(call).toHaveBeenCalledWith(
      "candidate_query",
      "/v1/search/query",
      { query: "young React developer in Dubai, 3+ years" },
      ADA,
      expect.anything()
    )
    expect(searches.runs[0]).toMatchObject({
      countries: ["AE"],
      levels: ["mid"],
      minYears: 3,
      keywords: null,
      verifiedOnly: false,
    })
    expect(searches.runs[0]!.embedding).toMatch(/^\[0\.01,0\.01,/)
  })

  it("reuses the same search within minutes instead of asking Lynx again", async () => {
    const { search, call, searches } = await setup()
    const first = (await search({ query: "React developer", countries: ["DE", "AE"] })).json()
    const again = (await search({ query: "react  developer", countries: ["AE", "DE"] })).json()
    expect(again.search.id).toBe(first.search.id)
    expect(call).toHaveBeenCalledTimes(1)
    expect(searches.runs).toHaveLength(1)
    // The recruiter's form countries and the ones Lynx read are combined.
    expect(searches.runs[0]!.countries).toEqual(["DE", "AE"])
  })

  it("falls back to keywords when Lynx can't read the words", async () => {
    const { search, searches } = await setup({
      call: async () => {
        throw new AiError("capped", "Daily limit reached")
      },
    })
    const view = (await search({ query: "React OR developer", verifiedOnly: true })).json().search
    expect(view).toMatchObject({ semantic: false, understood: null, rerank: "none" })
    expect(searches.runs[0]).toMatchObject({
      embedding: null,
      keywords: "react or developer",
      verifiedOnly: true,
      countries: null,
    })
  })

  it("matches by keywords when only the embedding failed", async () => {
    const { search, searches } = await setup({
      call: async () => ({ ...READ, embedding: null }),
    })
    const view = (await search({ query: "young React developer" })).json().search
    expect(view).toMatchObject({ semantic: false, rerank: "waiting" })
    // The words Lynx kept, so protected words never reach the keyword search.
    expect(searches.runs[0]!.keywords).toBe("react or developer")
  })

  it("lists by filters alone without words, and needs no AI call", async () => {
    const { search, call, searches } = await setup()
    const view = (await search({ countries: ["AE"] })).json().search
    expect(call).not.toHaveBeenCalled()
    expect(view.rerank).toBe("none")
    expect(searches.runs[0]).toMatchObject({ keywords: null, embedding: null, countries: ["AE"] })
  })

  it("is for members of approved companies only", async () => {
    const pending = await setup({ approved: false })
    expect((await pending.search({ query: "nurse" })).json().error).toBe("company_not_approved")

    const { search, app, as } = await setup()
    expect((await search({ query: "nurse" }, CY)).json().error).toBe("no_company")
    const candidate = await app.inject({
      method: "POST",
      url: "/recruiter/searches",
      headers: await auth.bearer(CANDIDATE),
      payload: { query: "nurse" },
    })
    expect(candidate.statusCode).toBe(403)
    const id = (await search({ query: "nurse" })).json().search.id
    const other = await app.inject({ url: `/recruiter/searches/${id}`, headers: await as(CY) })
    expect(other.statusCode).toBe(404)
  })

  it("validates the search", async () => {
    const { search } = await setup()
    expect((await search({ query: "x".repeat(301) })).statusCode).toBe(400)
    expect((await search({ countries: ["XX"] })).statusCode).toBe(400)
    expect((await search({ postingId: "00000000-0000-4000-8000-000000000009" })).statusCode).toBe(
      404
    )
  })

  it("re-ranks the top results once with Lynx's fit and reason", async () => {
    const { search, rerank, call } = await setup()
    const id = (await search({ query: "React developer" })).json().search.id

    const res = await rerank(id)
    expect(res.statusCode).toBe(200)
    const view = res.json().search
    expect(view.rerank).toBe("done")
    expect(
      view.candidates.map((c: { shortName: string; fit: number | null; rank: number }) => [
        c.shortName,
        c.fit,
        c.rank,
      ])
    ).toEqual([
      ["Person 3.", 80, 1],
      ["Person 2.", 50, 2],
      ["Person 1.", null, 3], // skipped by Lynx: after the judged ones
    ])
    expect(call).toHaveBeenLastCalledWith(
      "candidate_rerank",
      "/v1/search/rerank",
      expect.objectContaining({ query: "React developer", job: null }),
      ADA,
      expect.anything()
    )
    // Once only.
    expect((await rerank(id)).json().search.rerank).toBe("done")
    expect(call).toHaveBeenCalledTimes(2)
  })

  it("sends the job for a job's search, and records a failed re-ranking", async () => {
    const calls: { task: string; body: unknown }[] = []
    const { search, rerank, postings, companyId } = await setup({
      call: async (task, _path, body) => {
        calls.push({ task, body })
        if (task === "candidate_query") return READ
        throw new AiError("failed", "The AI service answered 502")
      },
    })
    const posting = await postings.store.create(companyId, ADA, {
      title: "Frontend Engineer",
      employment_type: "full_time",
      field: "software",
      seniority: "mid",
      country: "AE",
      city: "Dubai",
      remote: false,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      salary_period: null,
      description: "React and TypeScript for our booking app.",
      deadline: null,
      screening_questions: [],
      require_interview: false,
    })
    const view = (await search({ query: "Frontend Engineer", postingId: posting.id })).json().search
    expect(view.job).toEqual({ id: posting.id, title: "Frontend Engineer" })

    const res = (await rerank(view.id)).json().search
    expect(res).toMatchObject({ rerank: "unavailable", rerankError: "failed" })
    expect(calls[1]!.body).toMatchObject({
      job: { title: "Frontend Engineer", description: "React and TypeScript for our booking app." },
    })
  })

  it("says when Lynx's ranking is used up for the day", async () => {
    const { search, rerank } = await setup({
      call: async (task) => {
        if (task === "candidate_query") return READ
        throw new AiError("capped", "Daily limit reached")
      },
    })
    const id = (await search({ query: "React developer" })).json().search.id
    expect((await rerank(id)).json().search).toMatchObject({
      rerank: "unavailable",
      rerankError: "daily_limit",
    })
  })

  it("refuses a second re-ranking while one runs", async () => {
    const { search, rerank, searches } = await setup()
    const id = (await search({ query: "React developer" })).json().search.id
    searches.rows.get(id)!.rerank_started_at = new Date().toISOString()
    const res = await rerank(id)
    expect(res.statusCode).toBe(409)
    expect(res.json().error).toBe("rerank_in_progress")
  })
})

describe("rerankOrder and rerankState", () => {
  it("orders by fit and keeps the rank numbers it was given", () => {
    const docs = [
      { candidate_id: "a", rank: 1 },
      { candidate_id: "b", rank: 2 },
      { candidate_id: "c", rank: 4 }, // 3 stopped being visible
    ]
    const verdicts = new Map([
      [1, { fit: 40, reason: "A" }],
      [2, { fit: 40, reason: "B" }],
      [3, { fit: 91.6, reason: "C" }],
    ])
    expect(rerankOrder(docs, verdicts)).toEqual([
      { candidate_id: "c", rank: 1, fit: 92, reason: "C" },
      { candidate_id: "a", rank: 2, fit: 40, reason: "A" },
      { candidate_id: "b", rank: 4, fit: 40, reason: "B" },
    ])
  })

  it("knows when re-ranking is waiting, running, stale or not needed", () => {
    const now = Date.parse("2026-12-09T10:00:00Z")
    const row = {
      results: 3,
      understood: {
        text: "nurse",
        countries: [],
        minYears: null,
        verifiedOnly: false,
        ignored: [],
      },
      posting_id: null,
      rerank_started_at: null,
      reranked_at: null,
      rerank_error: null,
    } as unknown as SearchRow
    expect(rerankState(row, now)).toBe("waiting")
    expect(rerankState({ ...row, rerank_started_at: "2026-12-09T09:59:00Z" }, now)).toBe("running")
    expect(rerankState({ ...row, rerank_started_at: "2026-12-09T09:50:00Z" }, now)).toBe("waiting")
    expect(rerankState({ ...row, results: 0 }, now)).toBe("none")
    expect(rerankState({ ...row, understood: {} }, now)).toBe("none")
    const empty = { ...row, understood: { ...row.understood, text: "" } } as SearchRow
    expect(rerankState(empty, now)).toBe("none")
    expect(rerankState({ ...empty, posting_id: "p" }, now)).toBe("waiting")
  })
})

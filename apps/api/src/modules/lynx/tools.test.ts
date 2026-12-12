import { beforeAll, describe, expect, it, vi } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import type { LynxCard, LynxStreamEvent } from "../../shared/lynx.js"
import {
  CANDIDATE,
  fakeAdmin,
  memoryCandidates,
  memoryDb,
  memoryFacts,
  OTHER,
  SAMPLE,
  testAuth,
  usage,
} from "../../testing/helpers.js"
import { memoryInterviews } from "../../testing/interviews.js"
import { memoryLynx } from "../../testing/lynx.js"
import { AiError, type AiClient, type AiStreamEvent } from "../ai/client.js"
import type { FeedRow, OpportunityStore } from "../opportunities/store.js"
import { cardsAsText } from "./area.js"
import { shortId } from "./context.js"
import { MAX_TOOL_ROUNDS, STEP_TASK } from "./routes.js"
import { countryCode } from "./tools.js"

const JOB = "7d0f1c4e-8a9b-4c3d-9e2f-1a2b3c4d5e6f"

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

const ROW: FeedRow = {
  id: JOB,
  title: "Junior Data Analyst",
  company: "Example Co",
  location: null,
  country: "AE",
  city: "Dubai",
  remote: false,
  employment_type: "full_time",
  seniority: "entry",
  field: "data_ai",
  posted_at: "2026-11-25T00:00:00Z",
  deadline: null,
  url: "https://example.test/jobs/1",
  is_affiliated: false,
  source_id: "greenhouse",
  source_name: "Greenhouse company boards",
  source_kind: "ats",
  match_rank: 1,
  match_score: 0.72,
  match_label: "strong",
  match_reason: "Your SQL work fits this analyst role.",
  match_reranked: true,
  saved: false,
  total: 41,
}

function opportunities() {
  const queries: Parameters<OpportunityStore["feed"]>[0][] = []
  const store = {
    async feed(query) {
      queries.push(query)
      return [ROW]
    },
    async job(jobId) {
      if (jobId !== JOB) return null
      const { total: _total, ...row } = ROW
      return { ...row, description: "<p>Analyse data &amp; build reports.</p>", salary_text: null }
    },
  } as OpportunityStore
  return { store, queries }
}

type Round = AiStreamEvent[] | "fail"
type Sent = {
  context: { facts: { id: string; text: string }[] }
  messages: { role: string; content: string }[]
  steps?: { text: string; calls: { id: string; name: string }[]; results: unknown[] }[]
}

/** A fake AI client that plays one round per call to stream, recording what it was sent. */
function fakeAi(rounds: Round[], edit?: { content: unknown } | "capped") {
  const sent: Sent[] = []
  const tasks: string[] = []
  let used = 0
  const stream = vi.fn(
    async (task: string, _path: string, body: unknown, _user: string, opts?: object) => {
      tasks.push(`${task}${opts && "capped" in opts && opts.capped === false ? " (uncapped)" : ""}`)
      sent.push(structuredClone(body) as Sent)
      if (task === "lynx_chat") used++
      const round = rounds.shift() ?? [{ type: "text", delta: "Done." }]
      return (async function* (): AsyncGenerator<AiStreamEvent, void> {
        if (round === "fail") throw new AiError("failed", "stopped")
        yield* round
      })()
    }
  )
  const call = vi.fn(async (task: string, _path: string, body: { section: string }) => {
    if (edit === "capped") throw new AiError("capped", "cap")
    return {
      section: body.section,
      content: edit?.content,
      explanation: "Leads with impact.",
      usage: usage(task),
    }
  })
  const client = { usedToday: async () => used, stream, call } as unknown as AiClient
  return { client, sent, tasks }
}

const calls = (...list: [string, Record<string, unknown>][]): AiStreamEvent => ({
  type: "tool_calls",
  calls: list.map(([name, args], i) => ({ id: `call-${i}`, name, args })),
})

async function setup(rounds: Round[], edit?: { content: unknown } | "capped") {
  const ai = fakeAi(rounds, edit)
  const lynx = memoryLynx({ [CANDIDATE]: "Asha Rao" })
  const candidates = memoryCandidates()
  const facts = memoryFacts()
  const cvs = memoryDb()
  const jobs = opportunities()
  const interviews = memoryInterviews()
  const app = await buildApp(readEnv({ NODE_ENV: "test", AI_SERVICE_URL: "http://ai.test" }), {
    verifyToken: auth.verifyToken,
    supabaseAdmin: fakeAdmin(),
    aiClient: ai.client,
    lynxStore: lynx.store,
    cvStoreFor: (r) => cvs.storeFor(r.user!.id),
    candidateStoreFor: (r) => candidates.storeFor(r.user!.id),
    factStoreFor: (r) => facts.storeFor(r.user!.id),
    opportunityStoreFor: () => jobs.store,
    interviewStore: interviews.store,
  })
  return { app, ai, lynx, candidates, facts, cvs, jobs, interviews }
}
type Ctx = Awaited<ReturnType<typeof setup>>

async function parsedCv(ctx: Ctx) {
  const store = ctx.cvs.storeFor(CANDIDATE)
  const cv = await store.insertCv({
    storage_path: `${CANDIDATE}/cv.pdf`,
    file_name: "cv.pdf",
    media_type: "application/pdf",
    size_bytes: 100,
    status: "parsed",
  })
  await store.addVersion(cv.id, { source: "parsed", label: null, data: SAMPLE })
  return cv.id
}

function events(body: string): LynxStreamEvent[] {
  return body
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as LynxStreamEvent)
}

async function ask(ctx: Ctx, content = "Find me analyst jobs in the UAE", user = CANDIDATE) {
  const res = await ctx.app.inject({
    method: "POST",
    url: "/lynx/messages",
    headers: await auth.bearer(user),
    payload: { content },
  })
  return { res, stream: events(res.body) }
}

async function act(ctx: Ctx, messageId: string, index: number, action: string, user = CANDIDATE) {
  return ctx.app.inject({
    method: "POST",
    url: `/lynx/messages/${messageId}/cards/${index}`,
    headers: await auth.bearer(user),
    payload: { action },
  })
}

const done = (stream: LynxStreamEvent[]) => {
  const last = stream.at(-1)
  if (last?.type !== "done") throw new Error(`no done event: ${JSON.stringify(last)}`)
  return last.message
}

describe("Lynx's tools (7.2)", () => {
  it("finds jobs: a status, a card, then Lynx reads the results and answers", async () => {
    const ctx = await setup([
      [
        { type: "text", delta: "Let me look." },
        calls(["find_jobs", { query: "analyst", country: "United Arab Emirates" }]),
      ],
      [{ type: "text", delta: "The first one fits your SQL." }],
    ])
    const { res, stream } = await ask(ctx)

    expect(res.statusCode).toBe(200)
    expect(stream.map((e) => e.type)).toEqual([
      "start",
      "text",
      "status",
      "card",
      "text",
      "text",
      "done",
    ])
    expect(stream[2]).toEqual({
      type: "status",
      tool: "find_jobs",
      label: "Looking at your opportunities",
    })
    expect(stream[3]).toMatchObject({
      type: "card",
      card: {
        kind: "jobs",
        items: [{ id: JOB, title: "Junior Data Analyst", place: "Dubai, United Arab Emirates" }],
      },
    })
    // The feed is asked with the country's code, as the person would filter it.
    expect(ctx.jobs.queries[0]).toMatchObject({ view: "jobs", query: "analyst", country: "AE" })
    // The second round carries the step: the call and what it found.
    expect(ctx.ai.tasks).toEqual(["lynx_chat", `${STEP_TASK} (uncapped)`])
    const step = ctx.ai.sent[1]!.steps![0]!
    expect(step.text).toBe("Let me look.")
    expect(step.calls[0]).toMatchObject({ name: "find_jobs" })
    expect(step.results[0]).toMatchObject({
      id: "call-0",
      content: { total: 41, items: [{ id: JOB, fit: "strong" }] },
    })
    const reply = done(stream)
    expect(reply.content).toBe("Let me look.\n\nThe first one fits your SQL.")
    expect(reply.cards).toHaveLength(1)
    expect(ctx.lynx.messages.at(-1)!.cards).toHaveLength(1)
    await ctx.app.close()
  })

  it("offers the jobs ranked for them when no listing names the role, and says so", async () => {
    const ctx = await setup([
      [calls(["find_jobs", { query: "BI specialist", country: "UAE" }])],
      [],
    ])
    const feed = vi.spyOn(ctx.jobs.store, "feed")
    const unranked = { ...ROW, id: "b7e1c2d3-0000-4000-8000-000000000002", match_rank: null }
    feed.mockResolvedValueOnce([]).mockResolvedValueOnce([ROW, unranked])
    const { stream } = await ask(ctx, "Find me BI specialist jobs in the UAE")
    expect(feed.mock.calls.map(([q]) => q.query)).toEqual(["BI specialist", undefined])
    expect(feed.mock.calls[1]![0].country).toBe("AE")
    const { content } = ctx.ai.sent[1]!.steps![0]!.results[0] as {
      content: { total: number; role_not_found: string; items: { id: string }[] }
    }
    expect(content.role_not_found).toContain('"BI specialist"')
    expect(content.total).toBe(1)
    expect(content.items.map((i) => i.id)).toEqual([JOB])
    expect(stream.filter((e) => e.type === "card")).toHaveLength(1)
    await ctx.app.close()
  })

  it("shows nothing when the role isn't found and no job is ranked for them", async () => {
    const ctx = await setup([[calls(["find_jobs", { query: "BI specialist" }])], []])
    vi.spyOn(ctx.jobs.store, "feed")
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ...ROW, match_rank: null }])
    const { stream } = await ask(ctx)
    expect(ctx.ai.sent[1]!.steps![0]!.results[0]).toMatchObject({
      content: { total: 0, items: [], shown_to_candidate: false },
    })
    expect(stream.some((e) => e.type === "card")).toBe(false)
    await ctx.app.close()
  })

  it("reads a job's details as plain text", async () => {
    const ctx = await setup([[calls(["get_job", { job_id: JOB }])], []])
    await ask(ctx, "Tell me about this job")
    expect(ctx.ai.sent[1]!.steps![0]!.results[0]).toMatchObject({
      content: {
        title: "Junior Data Analyst",
        description: "Analyse data & build reports.",
        page: `/app/opportunities/${JOB}`,
      },
    })
    await ctx.app.close()
  })

  it("tells Lynx when the arguments are wrong or the tool doesn't exist, with no card", async () => {
    const ctx = await setup([
      [calls(["get_job", { job_id: "not-a-uuid" }], ["book_flight", {}])],
      [{ type: "text", delta: "I couldn't open that job." }],
    ])
    const { stream } = await ask(ctx)
    expect(stream.some((e) => e.type === "card")).toBe(false)
    const results = ctx.ai.sent[1]!.steps![0]!.results as { content: { error: string } }[]
    expect(results[0]!.content.error).toMatch(/don't fit get_job/)
    expect(results[1]!.content.error).toMatch(/no tool called book_flight/)
    expect(done(stream).content).toBe("I couldn't open that job.")
    await ctx.app.close()
  })

  it("reads the CV used for matching, section by section", async () => {
    const ctx = await setup([[calls(["read_cv", {}])], []])
    await parsedCv(ctx)
    await ask(ctx, "What does my CV say?")
    const result = ctx.ai.sent[1]!.steps![0]!.results[0] as {
      content: { version: number; sections: Record<string, string> }
    }
    expect(result.content.version).toBe(1)
    expect(Object.keys(result.content.sections)).not.toContain("basics")
    expect(result.content.sections.experience).toContain(SAMPLE.experience[0]!.title)
    expect(JSON.stringify(result)).not.toContain(SAMPLE.basics.email ?? "@")
    await ctx.app.close()
  })

  it("remembers a fact at once, and Undo removes it", async () => {
    const ctx = await setup([
      [calls(["remember", { category: "goal", text: "Wants to move to Dubai by 2027" }])],
      [{ type: "text", delta: "Noted." }],
    ])
    const { stream } = await ask(ctx, "I want to move to Dubai by 2027")
    const facts = await ctx.facts.storeFor(CANDIDATE).list()
    expect(facts).toMatchObject([{ text: "Wants to move to Dubai by 2027", source: "chat" }])
    const reply = done(stream)
    expect(reply.cards[0]).toMatchObject({ kind: "fact", status: "saved" })
    expect(ctx.ai.sent[1]!.steps![0]!.results[0]).toMatchObject({
      content: { saved: true, id: shortId(facts[0]!.id) },
    })

    const undo = await act(ctx, reply.id, 0, "undo")
    expect(undo.statusCode).toBe(200)
    expect(undo.json()).toMatchObject({ card: { kind: "fact", status: "undone" } })
    expect(await ctx.facts.storeFor(CANDIDATE).list()).toEqual([])
    expect((await act(ctx, reply.id, 0, "undo")).statusCode).toBe(409)
    expect(ctx.lynx.messages.at(-1)!.cards[0]).toMatchObject({ status: "undone" })
    await ctx.app.close()
  })

  it("won't undo a fact the person edited since, and undoes one they deleted", async () => {
    const ctx = await setup([
      [calls(["remember", { category: "goal", text: "Wants a remote role" }])],
      [],
      [calls(["remember", { category: "goal", text: "Wants to start in March" }])],
      [],
    ])
    const store = ctx.facts.storeFor(CANDIDATE)
    const first = done((await ask(ctx, "I want remote work")).stream)
    const [fact] = await store.list()
    await store.update(fact!.id, { category: "goal", text: "Wants a remote or hybrid role" })
    const edited = await act(ctx, first.id, 0, "undo")
    expect(edited.statusCode).toBe(409)
    expect(edited.json()).toEqual({ error: "fact_edited" })
    expect(await store.list()).toHaveLength(1)

    const second = done((await ask(ctx, "I'd like to start in March")).stream)
    const march = (await store.list()).find((f) => f.text === "Wants to start in March")
    await store.remove(march!.id)
    expect((await act(ctx, second.id, 0, "undo")).json()).toMatchObject({
      card: { status: "undone" },
    })
    await ctx.app.close()
  })

  it("corrects a fact by its short id, and Undo puts back the words and the source", async () => {
    const rounds: Round[] = []
    const ctx = await setup(rounds)
    const [fact] = await ctx.facts
      .storeFor(CANDIDATE)
      .add([{ category: "skill", text: "Knows Excel", source: "cv" }])
    rounds.push(
      [calls(["correct_fact", { fact_id: shortId(fact!.id), text: "Knows Excel and Power BI" }])],
      [{ type: "text", delta: "Updated." }]
    )

    const { stream } = await ask(ctx, "I know Power BI too")
    expect(ctx.ai.sent[0]!.context.facts).toEqual([
      { id: shortId(fact!.id), category: "skill", text: "Knows Excel" },
    ])
    const [changed] = await ctx.facts.storeFor(CANDIDATE).list()
    expect(changed).toMatchObject({ text: "Knows Excel and Power BI", source: "chat" })
    const reply = done(stream)
    expect(reply.cards[0]).toMatchObject({
      kind: "fact_changed",
      before: "Knows Excel",
      beforeSource: "cv",
      after: "Knows Excel and Power BI",
    })

    expect((await act(ctx, reply.id, 0, "undo")).statusCode).toBe(200)
    const [restored] = await ctx.facts.storeFor(CANDIDATE).list()
    // A CV fact edited and restored is the candidate's own: its CV link is gone.
    expect(restored).toMatchObject({ text: "Knows Excel", source: "candidate" })
    await ctx.app.close()
  })

  it("drafts a CV edit that changes nothing until Apply, which saves a new version", async () => {
    const summary = "Data analyst who turns SQL and Power BI into decisions."
    const ctx = await setup(
      [
        [calls(["suggest_cv_edit", { section: "summary", instruction: "Make it punchier" }])],
        [{ type: "text", delta: "Here's a draft." }],
      ],
      { content: summary }
    )
    const cvId = await parsedCv(ctx)
    const { stream } = await ask(ctx, "Make my summary punchier")

    const reply = done(stream)
    expect(reply.cards[0]).toMatchObject({
      kind: "cv_edit",
      cvId,
      version: 1,
      section: "summary",
      after: summary,
      status: "proposed",
    })
    expect(await ctx.cvs.storeFor(CANDIDATE).listVersions(cvId)).toHaveLength(1)

    expect((await act(ctx, reply.id, 0, "undo")).statusCode).toBe(422)
    const applied = await act(ctx, reply.id, 0, "apply")
    expect(applied.statusCode).toBe(200)
    expect(applied.json()).toMatchObject({ card: { status: "applied", savedVersion: 2 } })
    const latest = await ctx.cvs.storeFor(CANDIDATE).getVersion(cvId)
    expect(latest).toMatchObject({ version: 2, source: "ai_edit" })
    expect(latest!.data.basics.summary).toBe(summary)
    expect((await act(ctx, reply.id, 0, "apply")).statusCode).toBe(409)
    await ctx.app.close()
  })

  it("won't apply a CV edit after the CV changed, but can dismiss it", async () => {
    const ctx = await setup(
      [[calls(["suggest_cv_edit", { section: "summary", instruction: "Shorter please" }])], []],
      { content: "Short." }
    )
    const cvId = await parsedCv(ctx)
    const reply = done((await ask(ctx, "Shorten my summary")).stream)
    await ctx.cvs
      .storeFor(CANDIDATE)
      .addVersion(cvId, { source: "candidate_edit", label: null, data: SAMPLE })

    const apply = await act(ctx, reply.id, 0, "apply")
    expect(apply.statusCode).toBe(409)
    expect(apply.json()).toEqual({ error: "cv_changed" })
    expect((await act(ctx, reply.id, 0, "dismiss")).json()).toMatchObject({
      card: { status: "dismissed" },
    })
    await ctx.app.close()
  })

  it("explains when there's no CV or the CV edits are used up", async () => {
    const ctx = await setup(
      [
        [calls(["suggest_cv_edit", { section: "skills", instruction: "Add more tools" }])],
        [],
        [calls(["suggest_cv_edit", { section: "skills", instruction: "Add more tools" }])],
        [],
      ],
      "capped"
    )
    await ask(ctx, "Improve my skills section")
    expect(ctx.ai.sent[1]!.steps![0]!.results[0]).toMatchObject({
      content: { error: expect.stringMatching(/no CV/) },
    })
    await parsedCv(ctx)
    await ask(ctx, "Improve my skills section")
    expect(ctx.ai.sent[3]!.steps![0]!.results[0]).toMatchObject({
      content: { error: expect.stringMatching(/today's CV edits/) },
    })
    await ctx.app.close()
  })

  it("offers a practice interview while there are some left today", async () => {
    const ctx = await setup([[calls(["practice_interview", { track: "behavioral" }])], []])
    const { stream } = await ask(ctx, "Can I practise?")
    expect(done(stream).cards[0]).toEqual({
      kind: "interview",
      track: "behavioral",
      href: "/app/interviews/new?kind=practice&track=behavioral",
      left: 3,
    })
    await ctx.app.close()
  })

  it("stops after the last round of tools and keeps what was done", async () => {
    const remember = calls(["remember", { category: "goal", text: "Wants a remote role" }])
    const ctx = await setup(Array.from({ length: MAX_TOOL_ROUNDS + 2 }, () => [remember]))
    const { stream } = await ask(ctx, "Remember I want remote work")
    expect(ctx.ai.tasks).toHaveLength(MAX_TOOL_ROUNDS + 1)
    const reply = done(stream)
    expect(reply.cards).toHaveLength(MAX_TOOL_ROUNDS)
    expect(reply.content).toBe("Here's what I did.")
    await ctx.app.close()
  })

  it("keeps a reply whose tool acted, when Lynx fails after it", async () => {
    const ctx = await setup([
      [calls(["remember", { category: "goal", text: "Wants a remote role" }])],
      "fail",
    ])
    const { stream } = await ask(ctx, "Remember I want remote work")
    const reply = done(stream)
    expect(reply.content).toMatch(/couldn't finish this reply/)
    expect(reply.cards).toHaveLength(1)
    expect(ctx.lynx.messages.map((m) => m.role)).toEqual(["user", "assistant"])
    await ctx.app.close()
  })

  it("lets Lynx read earlier cards in the history", async () => {
    const ctx = await setup([
      [calls(["find_jobs", { query: "analyst" }])],
      [{ type: "text", delta: "Here they are." }],
    ])
    const start = (await ask(ctx)).stream[0]
    const chatId = start?.type === "start" ? start.chat.id : ""
    await ctx.app.inject({
      method: "POST",
      url: "/lynx/messages",
      headers: await auth.bearer(CANDIDATE),
      payload: { chatId, content: "Tell me about the first one" },
    })
    const history = ctx.ai.sent.at(-1)!.messages
    expect(history[1]!.content).toContain(`Junior Data Analyst at Example Co (id ${JOB})`)
    await ctx.app.close()
  })

  it("acts only on the person's own assistant cards", async () => {
    const ctx = await setup([
      [calls(["remember", { category: "goal", text: "Wants a remote role" }])],
      [],
    ])
    const { stream } = await ask(ctx, "Remember I want remote work")
    const reply = done(stream)
    // Someone else's message is as good as missing.
    expect((await act(ctx, reply.id, 0, "undo", OTHER)).statusCode).toBe(404)
    expect((await act(ctx, reply.id, 5, "undo")).statusCode).toBe(404)
    const start = stream[0]
    const question = start?.type === "start" ? start.message.id : ""
    expect((await act(ctx, question, 0, "undo")).statusCode).toBe(404)
    await ctx.app.close()
  })
})

describe("tool helpers", () => {
  it("reads a country as the model writes it", () => {
    expect(countryCode("United Arab Emirates")).toBe("AE")
    expect(countryCode("uae")).toBe("AE")
    expect(countryCode("DE")).toBe("DE")
    expect(countryCode("Atlantis")).toBeNull()
  })

  it("says what each card showed, for the history", () => {
    const cards: LynxCard[] = [
      {
        kind: "jobs",
        items: [{ id: JOB, title: "Analyst", company: null, place: null, reason: null }],
      },
      { kind: "interview", track: "technical", href: "/app/interviews/new", left: 2 },
    ]
    expect(cardsAsText(cards)).toBe(
      `[Shown: 1. Analyst (id ${JOB})]\n[Offered a technical practice interview]`
    )
  })
})

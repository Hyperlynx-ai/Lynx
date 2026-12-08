import { decodeJwt } from "jose"
import { beforeAll, describe, expect, it, vi } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import { CANDIDATE, fakeAdmin, OTHER, RECRUITER, ROLES, testAuth } from "../../testing/helpers.js"
import { fakeLiveKit, memoryInterviews } from "../../testing/interviews.js"
import { createLiveKitGateway } from "./livekit.js"
import { type AiClient, AiError } from "../ai/client.js"
import { candidateIdentity, hashKey, interviewCallbackUrl } from "./routes.js"

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

async function setup(options: { configured?: boolean; ai?: AiClient } = {}) {
  const db = memoryInterviews({ [CANDIDATE]: "Asha Rao" })
  const lk = fakeLiveKit()
  const app = await buildApp(
    readEnv({
      NODE_ENV: "test",
      AI_SERVICE_URL: "http://ai.test",
      INTERVIEW_CALLBACK_URL: "https://lynx-api-silk.vercel.app/",
    }),
    {
      verifyToken: auth.verifyToken,
      supabaseAdmin: fakeAdmin(ROLES),
      interviewStore: db.store,
      liveKit: options.configured === false ? undefined : lk.gateway,
      ...(options.ai ? { aiClient: options.ai } : {}),
    }
  )
  const start = async (payload: Record<string, unknown>, who = CANDIDATE) =>
    app.inject({
      method: "POST",
      url: "/me/interviews",
      headers: await auth.bearer(who),
      payload,
    })
  return { app, db, lk, start }
}

const PRACTICE = { kind: "practice", track: "behavioral", consent: true }

/** Starts an interview and returns what the agent received. */
async function started(ctx: Awaited<ReturnType<typeof setup>>, payload = PRACTICE) {
  const res = await ctx.start(payload)
  const meta = JSON.parse(ctx.lk.dispatches.at(-1)!.metadata) as {
    interview_id: string
    api_url: string
    key: string
  }
  return { res, meta, agent: { authorization: `Bearer ${meta.key}` } }
}

describe("starting an interview", () => {
  it("creates it, dispatches Lynx with a private key and returns the candidate's token", async () => {
    const ctx = await setup()
    const { res, meta } = await started(ctx)
    expect(res.statusCode).toBe(201)
    const body = res.json()
    expect(body.interview).toMatchObject({
      kind: "practice",
      track: "behavioral",
      status: "created",
      shareResults: false,
      shareRecording: false,
    })
    expect(body.connection).toEqual({
      serverUrl: "wss://lynx-test.livekit.cloud",
      token: `token-for-${candidateIdentity(CANDIDATE)}`,
    })
    // The agent gets the interview, where to report, and a key; only its hash is stored.
    expect(meta).toMatchObject({
      interview_id: body.interview.id,
      api_url: "https://lynx-api-silk.vercel.app",
    })
    expect(meta.key).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(ctx.db.rows.get(body.interview.id)!.key_hash).toBe(hashKey(meta.key))
    expect(JSON.stringify(body)).not.toContain(meta.key)
    expect(ctx.lk.dispatches[0]!.room).toBe(ctx.lk.tokens[0]!.room)
    expect(ctx.lk.tokens[0]!.name).toBe("Asha")
    expect(ctx.db.consents).toEqual([
      { userId: CANDIDATE, kind: "interview", granted: true, version: "2026-12-09.1" },
    ])
  })

  it("shares verification results by default and records each choice", async () => {
    const ctx = await setup()
    const res = await ctx.start({ kind: "verification", track: "technical", consent: true })
    expect(res.json().interview).toMatchObject({ shareResults: true, shareRecording: false })
    expect(ctx.db.consents.map((c) => [c.kind, c.granted])).toEqual([
      ["interview", true],
      ["interview_recording", true],
      ["interview_proctoring", true],
      ["interview_share_results", true],
      ["interview_share_recording", false],
    ])
  })

  it("needs consent and a known track", async () => {
    const ctx = await setup()
    expect((await ctx.start({ ...PRACTICE, consent: false })).statusCode).toBe(400)
    expect((await ctx.start({ ...PRACTICE, track: "astrology" })).statusCode).toBe(400)
    expect((await ctx.start({ ...PRACTICE, kind: "job" })).statusCode).toBe(400)
  })

  it("passes on the limits", async () => {
    const ctx = await setup()
    ctx.db.state.limit = "practice_limit"
    const limited = await ctx.start(PRACTICE)
    expect(limited.statusCode).toBe(429)
    expect(limited.json().error).toBe("practice_limit")
    ctx.db.state.limit = "interview_in_progress"
    expect((await ctx.start(PRACTICE)).statusCode).toBe(409)
    expect(ctx.lk.dispatches).toHaveLength(0)
  })

  it("marks the interview failed when LiveKit is down", async () => {
    const ctx = await setup()
    ctx.lk.state.fail = true
    const res = await ctx.start(PRACTICE)
    expect(res.statusCode).toBe(502)
    expect([...ctx.db.rows.values()][0]).toMatchObject({
      status: "failed",
      end_reason: "dispatch_failed",
    })
  })

  it("answers 503 without LiveKit settings, and is for candidates only", async () => {
    const off = await setup({ configured: false })
    expect((await off.start(PRACTICE)).statusCode).toBe(503)
    const ctx = await setup()
    expect((await ctx.start(PRACTICE, RECRUITER)).statusCode).toBe(403)
  })
})

describe("the agent's reports", () => {
  it("needs the interview's own key", async () => {
    const ctx = await setup()
    const { meta } = await started(ctx)
    const url = `/agent/interviews/${meta.interview_id}/context`
    expect((await ctx.app.inject({ url })).statusCode).toBe(401)
    const wrong = await ctx.app.inject({
      url,
      headers: { authorization: `Bearer ${"x".repeat(43)}` },
    })
    expect(wrong.statusCode).toBe(401)
    // A candidate's login token isn't an agent key either.
    expect((await ctx.app.inject({ url, headers: await auth.bearer(CANDIDATE) })).statusCode).toBe(
      401
    )
  })

  it("gives the context, then records the start and the finish", async () => {
    const ctx = await setup()
    const { meta, agent } = await started(ctx)
    const base = `/agent/interviews/${meta.interview_id}`

    const context = await ctx.app.inject({ url: `${base}/context`, headers: agent })
    expect(context.json()).toEqual({
      kind: "practice",
      track: "behavioral",
      firstName: "Asha",
      minutes: 12,
      candidateIdentity: candidateIdentity(CANDIDATE),
      job: null,
    })

    const go = () =>
      ctx.app.inject({
        method: "POST",
        url: `${base}/started`,
        headers: agent,
        payload: { model: "google:gemini-3.8-live" },
      })
    expect((await go()).statusCode).toBe(204)
    expect((await go()).statusCode).toBe(409)

    const transcript = [
      { role: "interviewer", text: "Welcome, Asha.", at: 1.2 },
      { role: "candidate", text: "Thank you.", at: 4 },
    ]
    const finish = () =>
      ctx.app.inject({
        method: "POST",
        url: `${base}/finished`,
        headers: agent,
        payload: { status: "completed", transcript, durationS: 715, reason: "finished_by_lynx" },
      })
    expect((await finish()).statusCode).toBe(204)
    expect((await finish()).statusCode).toBe(409)
    expect(ctx.db.rows.get(meta.interview_id)).toMatchObject({
      status: "completed",
      duration_s: 715,
      model: "google:gemini-3.8-live",
      transcript,
    })
    expect(ctx.db.aiCalls).toEqual([
      {
        userId: CANDIDATE,
        model: "google:gemini-3.8-live",
        status: "ok",
        latencyMs: 715_000,
        errorCode: null,
      },
    ])
    const over = await ctx.app.inject({ url: `${base}/context`, headers: agent })
    expect(over.statusCode).toBe(409)
  })

  it("refuses transcripts that don't match the shape", async () => {
    const ctx = await setup()
    const { meta, agent } = await started(ctx)
    const res = await ctx.app.inject({
      method: "POST",
      url: `/agent/interviews/${meta.interview_id}/finished`,
      headers: agent,
      payload: {
        status: "completed",
        transcript: [{ role: "system", text: "x", at: 0 }],
        durationS: 1,
        reason: "",
      },
    })
    expect(res.statusCode).toBe(400)
  })
})

const question = (stage: string, topic: string) => ({
  stage,
  topic,
  easier: `Easy: ${topic}?`,
  standard: `${topic}?`,
  harder: `Hard: ${topic}?`,
})

const AI_PLAN = {
  field_of_work: "Data analytics",
  level: "fresher",
  strengths: ["SQL"],
  gaps: [],
  claims: [],
  questions: [
    question("cv", "SQL project"),
    question("cv", "Internship"),
    question("track", "Messy data"),
    question("track", "Explaining a chart"),
    question("motivation", "Why the UAE"),
  ],
}

/** services/ai answering interview_plan with `answer` (or throwing it). */
function fakePlanAi(answer: unknown) {
  const call = vi.fn(async () => {
    if (answer instanceof Error) throw answer
    return answer
  })
  return { client: { usedToday: async () => 0, call } as unknown as AiClient, call }
}

describe("the interview plan (5.3)", () => {
  it("asks services/ai with the candidate's background and answers in camelCase", async () => {
    const ai = fakePlanAi({ plan: AI_PLAN, usage: {} })
    const ctx = await setup({ ai: ai.client })
    const { meta, agent } = await started(ctx)

    const res = await ctx.app.inject({
      url: `/agent/interviews/${meta.interview_id}/plan`,
      headers: agent,
    })

    expect(res.statusCode).toBe(200)
    expect(res.json().plan).toMatchObject({
      fieldOfWork: "Data analytics",
      level: "fresher",
      questions: expect.arrayContaining([expect.objectContaining({ topic: "Why the UAE" })]),
    })
    expect(ai.call).toHaveBeenCalledWith(
      "interview_plan",
      "/v1/interviews/plan",
      expect.objectContaining({
        track: "behavioral",
        kind: "practice",
        candidate: expect.objectContaining({ target_roles: ["Data Analyst"], skills: ["SQL"] }),
      }),
      CANDIDATE,
      expect.anything()
    )
  })

  it("says why there is no plan, so the agent uses its own", async () => {
    const failing = await setup({ ai: fakePlanAi(new AiError("failed", "down")).client })
    const one = await started(failing)
    const failed = await failing.app.inject({
      url: `/agent/interviews/${one.meta.interview_id}/plan`,
      headers: one.agent,
    })
    expect(failed.statusCode).toBe(502)
    expect(failed.json()).toEqual({ error: "plan_failed" })

    const odd = await setup({ ai: fakePlanAi({ plan: { ...AI_PLAN, questions: [] } }).client })
    const two = await started(odd)
    const invalid = await odd.app.inject({
      url: `/agent/interviews/${two.meta.interview_id}/plan`,
      headers: two.agent,
    })
    expect(invalid.statusCode).toBe(502)
    expect(invalid.json()).toEqual({ error: "plan_invalid" })

    const none = await setup()
    const three = await started(none)
    const missing = await none.app.inject({
      url: `/agent/interviews/${three.meta.interview_id}/plan`,
      headers: three.agent,
    })
    expect(missing.statusCode).toBe(503)

    const stranger = await none.app.inject({
      url: `/agent/interviews/${three.meta.interview_id}/plan`,
      headers: { authorization: "Bearer not-the-key" },
    })
    expect(stranger.statusCode).toBe(401)
  })

  it("keeps the plan the agent used with the finished interview", async () => {
    const ctx = await setup()
    const { meta, agent } = await started(ctx)
    const plan = {
      fieldOfWork: "Data analytics",
      level: "fresher",
      strengths: [],
      gaps: [],
      claims: [],
      questions: AI_PLAN.questions,
      source: "fallback",
      asked: [
        { n: 1, topic: "Tell me about yourself", level: 2, previous: "none", at: 3 },
        { n: 2, topic: "SQL project", level: 3, previous: "strong", at: 95.5 },
      ],
    }
    const finish = (body: Record<string, unknown>) =>
      ctx.app.inject({
        method: "POST",
        url: `/agent/interviews/${meta.interview_id}/finished`,
        headers: agent,
        payload: { status: "abandoned", transcript: [], durationS: 120, reason: "left", ...body },
      })
    expect(
      (await finish({ plan: { ...plan, asked: [{ ...plan.asked[0], level: 4 }] } })).statusCode
    ).toBe(400)
    expect((await finish({ plan })).statusCode).toBe(204)
    expect(ctx.db.rows.get(meta.interview_id)).toMatchObject({ plan })
  })
})

describe("job interviews (5.7)", () => {
  const JOB = "5f0f1c4e-8a9b-4c3d-9e2f-1a2b3c4d5e6f"
  const POSTING = "6f0f1c4e-8a9b-4c3d-9e2f-1a2b3c4d5e6f"
  const FOR_THE_JOB = { kind: "job", track: "job", jobId: JOB, consent: true }

  async function withJob(options: { ai?: AiClient } = {}) {
    const ctx = await setup(options)
    ctx.db.jobs.set(JOB, {
      title: "Junior Data Analyst",
      company: "Acme",
      description: "<p>Write <b>SQL</b> &amp; build dashboards.</p>",
      postingId: POSTING,
    })
    return ctx
  }

  it("starts the interview a job asks for: recorded and proctored, never shared on its own", async () => {
    const ctx = await withJob()
    const res = await ctx.start({ ...FOR_THE_JOB, shareResults: true, shareRecording: true })
    expect(res.statusCode).toBe(201)
    expect(res.json().interview).toMatchObject({
      kind: "job",
      track: "job",
      job: { jobId: JOB, title: "Junior Data Analyst", company: "Acme" },
      shareResults: false,
      shareRecording: false,
    })
    expect(ctx.db.rows.get(res.json().interview.id)!.posting_id).toBe(POSTING)
    expect(ctx.db.consents.map((c) => [c.kind, c.granted, c.version])).toEqual([
      ["interview", true, "2026-12-09.1"],
      ["interview_recording", true, "2026-12-09.1"],
      ["interview_proctoring", true, "2026-12-09.1"],
    ])
  })

  it("practises for any job, privately", async () => {
    const ctx = await withJob()
    const res = await ctx.start({ ...FOR_THE_JOB, kind: "practice" })
    expect(res.statusCode).toBe(201)
    expect(res.json().interview).toMatchObject({
      kind: "practice",
      job: { title: "Junior Data Analyst" },
    })
    expect(ctx.db.rows.get(res.json().interview.id)!.posting_id).toBeNull()
    expect(ctx.db.consents.map((c) => c.kind)).toEqual(["interview"])
  })

  it("needs the job, and one try per job", async () => {
    const ctx = await withJob()
    expect((await ctx.start({ ...FOR_THE_JOB, jobId: undefined })).statusCode).toBe(400)
    expect((await ctx.start({ ...PRACTICE, jobId: JOB })).statusCode).toBe(400)
    expect((await ctx.start({ ...FOR_THE_JOB, kind: "verification" })).statusCode).toBe(400)
    const unknown = await ctx.start({ ...FOR_THE_JOB, jobId: POSTING })
    expect(unknown.statusCode).toBe(404)
    expect(unknown.json().error).toBe("job_not_found")
    ctx.db.state.limit = "job_interview_taken"
    const taken = await ctx.start(FOR_THE_JOB)
    expect(taken.statusCode).toBe(409)
    expect(taken.json().error).toBe("job_interview_taken")
    ctx.db.state.limit = "already_applied"
    expect((await ctx.start(FOR_THE_JOB)).json().error).toBe("already_applied")
  })

  it("tells Lynx the job and plans the questions from its description", async () => {
    const ai = fakePlanAi({ plan: AI_PLAN, usage: {} })
    const ctx = await withJob({ ai: ai.client })
    const { meta, agent } = await started(ctx, FOR_THE_JOB as typeof PRACTICE)
    const base = `/agent/interviews/${meta.interview_id}`

    const context = await ctx.app.inject({ url: `${base}/context`, headers: agent })
    expect(context.json()).toMatchObject({
      kind: "job",
      track: "job",
      job: { jobId: JOB, title: "Junior Data Analyst", company: "Acme" },
    })
    expect((await ctx.app.inject({ url: `${base}/plan`, headers: agent })).statusCode).toBe(200)
    expect(ai.call).toHaveBeenCalledWith(
      "interview_plan",
      "/v1/interviews/plan",
      expect.objectContaining({
        track: "job",
        kind: "job",
        job: {
          title: "Junior Data Analyst",
          company: "Acme",
          description: "Write SQL & build dashboards.",
        },
      }),
      CANDIDATE,
      expect.anything()
    )
  })

  it("keeps the job's title and company when the job is gone", async () => {
    const ai = fakePlanAi({ plan: AI_PLAN, usage: {} })
    const ctx = await withJob({ ai: ai.client })
    const { meta, agent } = await started(ctx, FOR_THE_JOB as typeof PRACTICE)
    ctx.db.jobs.delete(JOB)
    await ctx.app.inject({ url: `/agent/interviews/${meta.interview_id}/plan`, headers: agent })
    expect(ai.call).toHaveBeenCalledWith(
      "interview_plan",
      "/v1/interviews/plan",
      expect.objectContaining({
        job: { title: "Junior Data Analyst", company: "Acme", description: null },
      }),
      CANDIDATE,
      expect.anything()
    )
  })
})

describe("the candidate's interviews", () => {
  it("lists their own and opens one with its transcript", async () => {
    const ctx = await setup()
    const { meta } = await started(ctx)
    const mine = await ctx.app.inject({
      url: "/me/interviews",
      headers: await auth.bearer(CANDIDATE),
    })
    expect(mine.json().interviews).toHaveLength(1)
    const one = await ctx.app.inject({
      url: `/me/interviews/${meta.interview_id}`,
      headers: await auth.bearer(CANDIDATE),
    })
    expect(one.json().interview).toMatchObject({ id: meta.interview_id, transcript: [] })
    const other = await ctx.app.inject({
      url: `/me/interviews/${meta.interview_id}`,
      headers: await auth.bearer(OTHER),
    })
    expect(other.statusCode).toBe(404)
  })
})

describe("LiveKit pieces", () => {
  it("gives the candidate a join token for camera and microphone, without the agent's key", async () => {
    const gateway = createLiveKitGateway("wss://lynx-test.livekit.cloud", "APItest", "s".repeat(40))
    const jwt = await gateway.candidateToken("interview-1", "candidate-1", "Asha")
    const claims = decodeJwt(jwt) as Record<string, unknown> & {
      video: Record<string, unknown>
    }
    expect(claims.sub).toBe("candidate-1")
    expect(claims.name).toBe("Asha")
    expect(claims.video).toMatchObject({
      room: "interview-1",
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishSources: ["camera", "microphone"],
    })
    expect(claims.video.roomAdmin).toBeFalsy()
    expect(claims).not.toHaveProperty("roomConfig")
    const lifetime = Number(claims.exp) - Math.floor(Date.now() / 1000)
    expect(lifetime).toBeGreaterThan(29 * 60)
    expect(lifetime).toBeLessThanOrEqual(30 * 60)
  })

  it("reports back to the right address", () => {
    const base = { API_PORT: 4000 }
    expect(interviewCallbackUrl(base)).toBe("http://localhost:4000")
    expect(
      interviewCallbackUrl({
        ...base,
        VERCEL_ENV: "production",
        VERCEL_URL: "lynx-api-abc.vercel.app",
        VERCEL_PROJECT_PRODUCTION_URL: "lynx-api-silk.vercel.app",
      })
    ).toBe("https://lynx-api-silk.vercel.app")
    expect(
      interviewCallbackUrl({ ...base, VERCEL_ENV: "preview", VERCEL_URL: "x.vercel.app" })
    ).toBe("https://x.vercel.app")
  })
})

import { beforeAll, describe, expect, it, vi } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import { SCORE_RUBRIC, SCORE_SKILLS } from "../../shared/interviews.js"
import { CANDIDATE, fakeAdmin, OTHER, ROLES, testAuth } from "../../testing/helpers.js"
import { fakeLiveKit, memoryInterviews } from "../../testing/interviews.js"
import { type AiClient, AiError } from "../ai/client.js"
import { currentVerification } from "./routes.js"
import { enoughToScore, scoreRequest, toScorecard } from "./scoring.js"

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

const SKILLS = Object.keys(SCORE_SKILLS.technical)

/** services/ai's interview_score answer, with every skill at `score`. */
const reply = (score = 4, changes: Record<string, unknown> = {}) => ({
  score: {
    enough: true,
    skills: SKILLS.map((skill) => ({
      skill,
      score,
      evidence: "I compared the totals with the finance sheet",
      note: `Why ${skill}.`,
    })),
    strengths: ["You gave a number for the result."],
    improvements: ["Say how you would automate the check."],
    questions: [{ n: 2, topic: "Dashboard", stronger: "Name the check you ran." }],
    ...changes,
  },
  usage: {
    task: "interview_score",
    model: "minimaxai/minimax-m3.1-flash",
    input_tokens: 2000,
    output_tokens: 900,
    latency_ms: 50_000,
    cost_usd: null,
  },
})

/** A transcript where the candidate says `words` words over three answers. */
function transcript(words = 90) {
  const answer = Array.from({ length: Math.ceil(words / 3) }, (_, i) => `word${i}`).join(" ")
  return [
    { role: "interviewer", text: "Tell me about yourself.", at: 5 },
    { role: "candidate", text: answer, at: 10 },
    { role: "interviewer", text: "How did you check the numbers?", at: 90 },
    { role: "candidate", text: answer, at: 95 },
    { role: "candidate", text: answer, at: 120 },
  ]
}

function fakeAi(...answers: unknown[]) {
  const call = vi.fn(async () => {
    const answer = answers.length > 1 ? answers.shift() : answers[0]
    if (answer instanceof Error) throw answer
    return answer
  })
  return { client: { usedToday: async () => 0, call } as unknown as AiClient, call }
}

async function setup(ai = fakeAi(reply())) {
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
      liveKit: lk.gateway,
      aiClient: ai.client,
    }
  )

  /** Starts an interview and has the agent end it. Returns its id. */
  async function ended(
    kind: "practice" | "verification" = "verification",
    status = "completed",
    lines = transcript()
  ) {
    const res = await app.inject({
      method: "POST",
      url: "/me/interviews",
      headers: await auth.bearer(CANDIDATE),
      payload: { kind, track: "technical", consent: true },
    })
    const meta = JSON.parse(lk.dispatches.at(-1)!.metadata) as { interview_id: string; key: string }
    expect(res.statusCode).toBe(201)
    // The browser proctors verification interviews (5.6); without it they need review.
    if (kind === "verification") {
      const watched = await app.inject({
        method: "POST",
        url: `/me/interviews/${meta.interview_id}/proctoring/start`,
        headers: await auth.bearer(CANDIDATE),
        payload: { checks: ["face", "phone", "tab", "fullscreen"] },
      })
      expect(watched.statusCode).toBe(204)
    }
    const done = await app.inject({
      method: "POST",
      url: `/agent/interviews/${meta.interview_id}/finished`,
      headers: { authorization: `Bearer ${meta.key}` },
      payload: { status, transcript: lines, durationS: 700, reason: "finished_by_lynx" },
    })
    expect(done.statusCode).toBe(204)
    return meta.interview_id
  }

  const score = async (id: string, who = CANDIDATE) =>
    app.inject({
      method: "POST",
      url: `/me/interviews/${id}/score`,
      headers: await auth.bearer(who),
    })

  return { app, db, ai, ended, score }
}

describe("scoring an interview (5.4)", () => {
  it("scores the track's skills once and keeps the scorecard", async () => {
    const ctx = await setup()
    const id = await ctx.ended()

    const res = await ctx.score(id)

    expect(res.statusCode).toBe(200)
    const interview = res.json().interview
    expect(interview).toMatchObject({ scoreStatus: "done", score: 80 })
    expect(interview.scorecard.skills.map((s: { skill: string }) => s.skill)).toEqual(SKILLS)
    expect(interview.scorecard.rubric).toBe(SCORE_RUBRIC)
    expect(interview.verifiedUntil).not.toBeNull()
    // Only the transcript and track went to services/ai: no name.
    const [task, path, body, userId] = ctx.ai.call.mock.calls[0] as unknown as unknown[]
    expect([task, path, userId]).toEqual(["interview_score", "/v1/interviews/score", CANDIDATE])
    expect(JSON.stringify(body)).not.toContain("Asha")

    // Opening it again doesn't score it again.
    expect((await ctx.score(id)).json().interview.score).toBe(80)
    expect(ctx.ai.call).toHaveBeenCalledTimes(1)
    const list = await ctx.app.inject({
      url: "/me/interviews",
      headers: await auth.bearer(CANDIDATE),
    })
    expect(list.json().verified).toMatchObject({ interviewId: id, score: 80 })
  })

  it("doesn't score what is too short, still running, or someone else's", async () => {
    const ctx = await setup()
    const short = await ctx.ended("practice", "completed", transcript(20))
    const res = await ctx.score(short)
    expect(res.json().interview).toMatchObject({ scoreStatus: "skipped", score: null })
    expect(ctx.ai.call).not.toHaveBeenCalled()

    const noShow = await ctx.ended("practice", "no_show", [])
    expect((await ctx.score(noShow)).json()).toEqual({ error: "not_scorable" })
    expect((await ctx.score(short, OTHER)).statusCode).toBe(404)
  })

  it("lets the candidate try again after a failure, but not twice at once", async () => {
    const ctx = await setup(fakeAi(new AiError("failed", "down"), reply(3)))
    const id = await ctx.ended("practice")

    const failed = await ctx.score(id)
    expect(failed.statusCode).toBe(502)
    expect(ctx.db.rows.get(id)!.score_status).toBe("failed")

    ctx.db.rows.get(id)!.score_status = "scoring"
    ctx.db.rows.get(id)!.scoring_started_at = new Date().toISOString()
    expect((await ctx.score(id)).json()).toEqual({ error: "scoring_in_progress" })

    ctx.db.rows.get(id)!.score_status = "failed"
    const again = await ctx.score(id)
    expect(again.json().interview).toMatchObject({ scoreStatus: "done", score: 60 })
    // A practice interview never gives the badge.
    expect(again.json().interview.verifiedUntil).toBeNull()
  })

  it("refuses a scorecard that skips a skill", async () => {
    const partial = reply(4, { skills: reply().score.skills.slice(0, 3) })
    const ctx = await setup(fakeAi(partial))
    const id = await ctx.ended()
    expect((await ctx.score(id)).json()).toEqual({ error: "scoring_failed" })
    expect(ctx.db.rows.get(id)!.score_status).toBe("failed")
  })

  it("says so when the daily limit is reached", async () => {
    const ctx = await setup(fakeAi(new AiError("capped", "limit")))
    const id = await ctx.ended()
    expect((await ctx.score(id)).statusCode).toBe(429)
  })
})

describe("scoring rules", () => {
  it("needs two answers and 60 words from the candidate", () => {
    expect(enoughToScore(transcript(90) as never)).toBe(true)
    expect(enoughToScore(transcript(30) as never)).toBe(false)
    expect(enoughToScore([{ role: "candidate", text: "word ".repeat(100), at: 1 }] as never)).toBe(
      false
    )
  })

  it("sends the asked questions when the plan is there", () => {
    const body = scoreRequest({ kind: "practice", track: "technical" }, [], {
      fieldOfWork: "Data analytics",
      level: "fresher",
      strengths: [],
      gaps: [],
      claims: [],
      questions: [],
      source: "fallback",
      asked: [{ n: 1, topic: "Tell me about yourself", level: 2, previous: "none", at: 4 }],
    })
    // The plan fails UsedPlan (no questions): nothing from it is sent.
    expect(body).toMatchObject({ field_of_work: null, asked: [] })
  })

  it("scores a job interview against the job (5.7)", () => {
    const job = { title: "Junior Data Analyst", company: "Acme", description: "Write SQL." }
    expect(scoreRequest({ kind: "job", track: "job" }, [], null, job)).toMatchObject({
      track: "job",
      kind: "job",
      job,
    })
    expect(scoreRequest({ kind: "practice", track: "technical" }, [], null)).not.toHaveProperty(
      "job"
    )
  })

  it("makes no scorecard when the model found too little", () => {
    expect(toScorecard("technical", reply(4, { enough: false }) as never)).toBeNull()
  })

  it("gives the badge from the newest verification interview that still counts", () => {
    const row = (score: number, endedAt: string) =>
      ({
        id: `i-${score}`,
        kind: "verification",
        status: "completed",
        score_status: "done",
        score,
        ended_at: endedAt,
      }) as never
    const now = Date.parse("2026-12-07T12:00:00Z")
    expect(
      currentVerification([row(64, "2026-12-01T00:00:00Z"), row(75, "2026-11-01T00:00:00Z")], now)
    ).toMatchObject({ interviewId: "i-75", score: 75 })
    expect(currentVerification([row(90, "2025-11-01T00:00:00Z")], now)).toBeNull()
  })
})

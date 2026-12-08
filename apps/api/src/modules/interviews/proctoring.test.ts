import { beforeAll, describe, expect, it } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import { CANDIDATE, fakeAdmin, OTHER, ROLES, testAuth } from "../../testing/helpers.js"
import {
  fakeLiveKit,
  memoryInterviews,
  memoryRecordingFiles,
  memorySnapshotFiles,
} from "../../testing/interviews.js"
import { decodeSnapshot, LATE_REPORT_MS } from "./proctoring.js"

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

const STAFF = "44444444-4444-4444-4444-444444444444"
const CRON_SECRET = "a-test-cron-secret-of-some-length"
const DAY = 86_400_000
/** The first bytes of a JPEG, base64: enough for the server's check. */
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]).toString("base64")
const ALL_CHECKS = ["face", "phone", "tab", "fullscreen"]

async function setup() {
  const db = memoryInterviews({ [CANDIDATE]: "Asha Rao" }, { [CANDIDATE]: "asha@example.test" })
  const lk = fakeLiveKit()
  const snapshots = memorySnapshotFiles()
  const recordings = memoryRecordingFiles()
  const app = await buildApp(
    readEnv({
      NODE_ENV: "test",
      AI_SERVICE_URL: "http://ai.test",
      INTERVIEW_CALLBACK_URL: "https://lynx-api-silk.vercel.app/",
      CRON_SECRET,
    }),
    {
      verifyToken: auth.verifyToken,
      supabaseAdmin: fakeAdmin({ ...ROLES, [STAFF]: "admin" }),
      interviewStore: db.store,
      liveKit: lk.gateway,
      recordingFiles: recordings.gateway,
      snapshotFiles: snapshots.gateway,
    }
  )
  const as = async (who = CANDIDATE) => auth.bearer(who)

  /** Starts an interview and returns its id and the agent's key. */
  async function started(kind: "practice" | "verification" = "verification") {
    const res = await app.inject({
      method: "POST",
      url: "/me/interviews",
      headers: await as(),
      payload: { kind, track: "technical", consent: true },
    })
    expect(res.statusCode).toBe(201)
    return JSON.parse(lk.dispatches.at(-1)!.metadata) as { interview_id: string; key: string }
  }
  const finish = (meta: { interview_id: string; key: string }) =>
    app.inject({
      method: "POST",
      url: `/agent/interviews/${meta.interview_id}/finished`,
      headers: { authorization: `Bearer ${meta.key}` },
      payload: {
        status: "completed",
        transcript: [{ role: "candidate", text: "Hello.", at: 3 }],
        durationS: 700,
        reason: "finished_by_lynx",
      },
    })
  const watch = async (id: string, checks = ALL_CHECKS, who = CANDIDATE) =>
    app.inject({
      method: "POST",
      url: `/me/interviews/${id}/proctoring/start`,
      headers: await as(who),
      payload: { checks },
    })
  const report = async (id: string, events: Record<string, unknown>[], who = CANDIDATE) =>
    app.inject({
      method: "POST",
      url: `/me/interviews/${id}/proctoring/events`,
      headers: await as(who),
      payload: { events },
    })
  const detail = async (id: string) =>
    (await app.inject({ url: `/me/interviews/${id}`, headers: await as() })).json().interview
  /** A scored, completed verification interview the candidate shares. */
  function scored(id: string) {
    Object.assign(db.rows.get(id)!, { score_status: "done", score: 80 })
  }

  return { app, db, snapshots, recordings, as, started, finish, watch, report, detail, scored }
}

describe("proctoring a verification interview (5.6)", () => {
  it("starts once, for verification interviews only", async () => {
    const ctx = await setup()
    const meta = await ctx.started()
    const id = meta.interview_id

    expect((await ctx.watch(id, ALL_CHECKS, OTHER)).statusCode).toBe(404)
    expect((await ctx.watch(id)).statusCode).toBe(204)
    expect(ctx.db.rows.get(id)).toMatchObject({ integrity: "clear", proctoring_checks: ALL_CHECKS })
    // A second start (a reload) keeps the first.
    expect((await ctx.watch(id, ["tab"])).statusCode).toBe(204)
    expect(ctx.db.rows.get(id)!.proctoring_checks).toEqual(ALL_CHECKS)

    const practice = await ctx.started("practice")
    expect((await ctx.watch(practice.interview_id)).json()).toEqual({ error: "not_proctored" })
    expect(ctx.db.consents.filter((c) => c.kind === "interview_proctoring")).toHaveLength(1)

    await ctx.finish(meta)
    expect((await ctx.watch(id)).json()).toEqual({ error: "interview_over" })
  })

  it("stores flagged moments with snapshots of camera flags only", async () => {
    const ctx = await setup()
    const { interview_id: id } = await ctx.started()
    expect((await ctx.report(id, [{ kind: "no_face", at: 10, durationS: 6 }])).json()).toEqual({
      error: "not_started",
    })
    await ctx.watch(id)

    const res = await ctx.report(id, [
      { kind: "looking_away", at: 40, durationS: 9, snapshot: JPEG },
      { kind: "tab_hidden", at: 50, durationS: 4, snapshot: JPEG },
      { kind: "no_face", at: 70, durationS: 6, snapshot: "bm90IGEganBlZw==" },
    ])
    expect(res.statusCode).toBe(204)
    expect(ctx.db.events.map((e) => [e.kind, e.snapshot_path !== null])).toEqual([
      ["looking_away", true],
      ["tab_hidden", false],
      // Not a JPEG: the flag is kept, the picture dropped.
      ["no_face", false],
    ])
    const path = ctx.db.events[0]!.snapshot_path!
    expect(path).toMatch(new RegExp(`^${CANDIDATE}/${id}-[0-9a-f-]{36}\\.jpg$`))
    expect(ctx.snapshots.files.has(path)).toBe(true)
    expect(ctx.db.rows.get(id)!.integrity).toBe("minor")

    // A phone needs a person to look.
    await ctx.report(id, [{ kind: "phone", at: 95, durationS: 4, snapshot: JPEG }])
    expect(ctx.db.rows.get(id)!.integrity).toBe("needs_review")

    const proctoring = (await ctx.detail(id)).proctoring
    expect(proctoring).toMatchObject({ summary: "needs_review", hold: "under_review" })
    expect(proctoring.moments.map((m: { label: string }) => m.label)).toEqual([
      "Turned away from the screen",
      "Left the interview tab",
      "No face in view",
      "Phone in view",
    ])
    expect(proctoring.moments[0].snapshotUrl).toBe(
      `https://storage.test/snapshot/${path}?expires=3600`
    )
  })

  it("accepts what's left for 15 minutes after the end, and only so many", async () => {
    const ctx = await setup()
    const meta = await ctx.started()
    const id = meta.interview_id
    await ctx.watch(id)
    await ctx.finish(meta)
    expect((await ctx.report(id, [{ kind: "tab_hidden", at: 650, durationS: 3 }])).statusCode).toBe(
      204
    )
    ctx.db.rows.get(id)!.ended_at = new Date(Date.now() - LATE_REPORT_MS - 1000).toISOString()
    expect((await ctx.report(id, [{ kind: "tab_hidden", at: 660, durationS: 3 }])).json()).toEqual({
      error: "interview_over",
    })

    const other = await ctx.started()
    await ctx.watch(other.interview_id)
    const many = Array.from({ length: 20 }, (_, i) => ({ kind: "focus_lost", at: i, durationS: 6 }))
    for (let i = 0; i < 6; i++) await ctx.report(other.interview_id, many)
    expect((await ctx.report(other.interview_id, many)).json()).toEqual({
      error: "too_many_events",
    })
  })

  it("holds the badge when the browser never watched, until someone clears it", async () => {
    const ctx = await setup()
    const meta = await ctx.started()
    expect((await ctx.finish(meta)).statusCode).toBe(204)
    const id = meta.interview_id
    ctx.scored(id)

    expect(await ctx.detail(id)).toMatchObject({
      integrity: "needs_review",
      verificationHold: "under_review",
      verifiedUntil: null,
    })
  })
})

describe("the Hyperlynx team's review (5.6)", () => {
  async function flagged() {
    const ctx = await setup()
    const meta = await ctx.started()
    const id = meta.interview_id
    await ctx.watch(id)
    await ctx.report(id, [{ kind: "several_faces", at: 120, durationS: 5, snapshot: JPEG }])
    await ctx.finish(meta)
    ctx.scored(id)
    return { ...ctx, id }
  }
  const review = async (
    ctx: Awaited<ReturnType<typeof flagged>>,
    payload: Record<string, unknown>,
    who = STAFF
  ) =>
    ctx.app.inject({
      method: "POST",
      url: `/admin/interviews/${ctx.id}/review`,
      headers: await ctx.as(who),
      payload,
    })

  it("lists interviews that need review, for admins only", async () => {
    const ctx = await flagged()
    const queue = await ctx.app.inject({ url: "/admin/interviews", headers: await ctx.as(STAFF) })
    expect(queue.statusCode).toBe(200)
    expect(queue.json()).toMatchObject({
      counts: { to_review: 1, reviewed: 0 },
      interviews: [
        {
          id: ctx.id,
          score: 80,
          integrity: "needs_review",
          review: null,
          candidate: { name: "Asha Rao", email: "asha@example.test" },
          flags: { several_faces: 1 },
        },
      ],
    })
    const denied = await ctx.app.inject({ url: "/admin/interviews", headers: await ctx.as() })
    expect(denied.statusCode).toBe(403)

    const one = await ctx.app.inject({
      url: `/admin/interviews/${ctx.id}`,
      headers: await ctx.as(STAFF),
    })
    expect(one.json().interview.proctoring.moments[0]).toMatchObject({
      kind: "several_faces",
      at: 120,
    })
  })

  it("clearing the flags gives the badge", async () => {
    const ctx = await flagged()
    const res = await review(ctx, { decision: "cleared" })
    expect(res.statusCode).toBe(200)
    expect(ctx.db.rows.get(ctx.id)).toMatchObject({
      integrity_review: "cleared",
      integrity_reviewed_by: STAFF,
    })
    const interview = await ctx.detail(ctx.id)
    expect(interview.verificationHold).toBeNull()
    expect(interview.verifiedUntil).not.toBeNull()
    expect(interview.proctoring.reviewNote).toBeNull()
  })

  it("upholding them needs a note, which the candidate reads", async () => {
    const ctx = await flagged()
    expect((await review(ctx, { decision: "upheld" })).statusCode).toBe(400)
    expect((await review(ctx, { decision: "upheld", note: "  " })).statusCode).toBe(400)
    expect((await review(ctx, { decision: "cleared" }, CANDIDATE)).statusCode).toBe(403)

    const note = "Another person answered the second question for you."
    expect((await review(ctx, { decision: "upheld", note })).statusCode).toBe(200)
    const interview = await ctx.detail(ctx.id)
    expect(interview).toMatchObject({ verificationHold: "upheld", verifiedUntil: null })
    expect(interview.proctoring).toMatchObject({ review: "upheld", reviewNote: note })
  })
})

describe("deleting snapshots after 30 days (5.6)", () => {
  it("removes old pictures and keeps the flagged moments", async () => {
    const ctx = await setup()
    const { interview_id: id } = await ctx.started()
    await ctx.watch(id)
    await ctx.report(id, [
      { kind: "phone", at: 30, durationS: 3, snapshot: JPEG },
      { kind: "no_face", at: 60, durationS: 6, snapshot: JPEG },
    ])
    const [old, recent] = ctx.db.events
    old!.created_at = new Date(Date.now() - 31 * DAY).toISOString()
    const oldPath = old!.snapshot_path!

    const res = await ctx.app.inject({
      url: "/cron/recordings",
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    })
    expect(res.json()).toEqual({ deleted: 0, snapshots: 1 })
    expect(ctx.snapshots.removed).toEqual([oldPath])
    expect(old).toMatchObject({ snapshot_path: null })
    expect(old!.snapshot_deleted_at).not.toBeNull()
    expect(recent!.snapshot_path).not.toBeNull()

    const moments = (await ctx.detail(id)).proctoring.moments
    expect(moments[0]).toMatchObject({ snapshotUrl: null, snapshotDeleted: true })
  })
})

describe("checking snapshots", () => {
  it("takes small JPEGs only", () => {
    expect(decodeSnapshot(JPEG)).not.toBeNull()
    expect(decodeSnapshot(`data:image/jpeg;base64,${JPEG}`)).not.toBeNull()
    expect(decodeSnapshot(Buffer.from("GIF89a").toString("base64"))).toBeNull()
    expect(decodeSnapshot("not base64!")).toBeNull()
    const big = Buffer.alloc(200 * 1024, 0)
    big.set([0xff, 0xd8, 0xff])
    expect(decodeSnapshot(big.toString("base64"))).toBeNull()
  })
})

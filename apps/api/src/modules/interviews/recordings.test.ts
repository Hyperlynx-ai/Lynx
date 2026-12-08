import { beforeAll, describe, expect, it } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import { CANDIDATE, fakeAdmin, OTHER, ROLES, testAuth } from "../../testing/helpers.js"
import { fakeLiveKit, memoryInterviews, memoryRecordingFiles } from "../../testing/interviews.js"
import { recordingStatus, UPLOAD_STALE_MS } from "./recordings.js"
import { INTERVIEW_CONSENT_VERSION } from "./routes.js"

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

const CRON_SECRET = "a-test-cron-secret-of-some-length"
const DAY = 86_400_000

async function setup(env: Record<string, string> = { CRON_SECRET }) {
  const db = memoryInterviews({ [CANDIDATE]: "Asha Rao" })
  const lk = fakeLiveKit()
  const files = memoryRecordingFiles()
  const app = await buildApp(
    readEnv({
      NODE_ENV: "test",
      AI_SERVICE_URL: "http://ai.test",
      INTERVIEW_CALLBACK_URL: "https://lynx-api-silk.vercel.app/",
      ...env,
    }),
    {
      verifyToken: auth.verifyToken,
      supabaseAdmin: fakeAdmin(ROLES),
      interviewStore: db.store,
      liveKit: lk.gateway,
      recordingFiles: files.gateway,
    }
  )

  /** Starts an interview; `end` has the agent report it finished. Returns its id. */
  async function started(
    kind: "practice" | "verification" = "verification",
    choices: { shareResults?: boolean; shareRecording?: boolean } = {},
    end = true
  ) {
    const res = await app.inject({
      method: "POST",
      url: "/me/interviews",
      headers: await auth.bearer(CANDIDATE),
      payload: { kind, track: "technical", consent: true, ...choices },
    })
    expect(res.statusCode).toBe(201)
    const meta = JSON.parse(lk.dispatches.at(-1)!.metadata) as { interview_id: string; key: string }
    if (end) {
      const done = await app.inject({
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
      expect(done.statusCode).toBe(204)
    }
    return meta.interview_id
  }

  const as = async (who = CANDIDATE) => auth.bearer(who)
  const upload = async (id: string, body = { mediaType: "video/webm", bytes: 30_000_000 }) =>
    app.inject({
      method: "POST",
      url: `/me/interviews/${id}/recording`,
      headers: await as(),
      payload: body,
    })
  const saved = async (id: string, who = CANDIDATE) =>
    app.inject({
      method: "POST",
      url: `/me/interviews/${id}/recording/saved`,
      headers: await as(who),
    })
  const share = async (id: string, payload: Record<string, boolean>) =>
    app.inject({
      method: "PATCH",
      url: `/me/interviews/${id}/sharing`,
      headers: await as(),
      payload,
    })
  const cron = (authorization?: string) =>
    app.inject({
      url: "/cron/recordings",
      headers: authorization ? { authorization } : {},
    })

  return { app, db, files, started, upload, saved, share, cron, as }
}

describe("recording a verification interview (5.5)", () => {
  it("uploads straight to Storage, then keeps the file once it's there", async () => {
    const ctx = await setup()
    const id = await ctx.started()

    const res = await ctx.upload(id)
    expect(res.statusCode).toBe(200)
    const path = `${CANDIDATE}/${id}.webm`
    expect(res.json().uploadUrl).toBe(`https://storage.test/upload/${path}?token=t`)
    expect(ctx.db.rows.get(id)).toMatchObject({
      recording_status: "uploading",
      recording_path: path,
      recording_media_type: "video/webm",
    })

    // Nothing uploaded yet.
    expect((await ctx.saved(id)).json()).toEqual({ error: "recording_missing" })
    ctx.files.files.set(path, 29_500_000)
    const done = await ctx.saved(id)
    expect(done.statusCode).toBe(200)
    expect(done.json().interview.recording).toMatchObject({
      status: "ready",
      mediaType: "video/webm",
      bytes: 29_500_000,
      url: `https://storage.test/play/${path}?expires=3600`,
    })
    // Kept 30 days after the interview.
    const keptUntil = Date.parse(done.json().interview.recording.keptUntil)
    expect(keptUntil - Date.parse(ctx.db.rows.get(id)!.ended_at!)).toBe(30 * DAY)
    // The storage path itself never leaves the API.
    expect(JSON.stringify(done.json())).not.toContain("recording_path")

    // Saved once: no second upload.
    expect((await ctx.upload(id)).json()).toEqual({ error: "recording_saved" })
    const list = await ctx.app.inject({ url: "/me/interviews", headers: await ctx.as() })
    expect(list.json().interviews[0].recordingStatus).toBe("ready")
  })

  it("records only verification interviews of your own that started", async () => {
    const ctx = await setup()
    const practice = await ctx.started("practice")
    expect((await ctx.upload(practice)).json()).toEqual({ error: "not_recorded" })

    const notJoined = await ctx.started("verification", {}, false)
    expect((await ctx.upload(notJoined)).json()).toEqual({ error: "not_started" })
    expect((await ctx.saved(notJoined, OTHER)).statusCode).toBe(404)

    const tooBig = await ctx.upload(notJoined, { mediaType: "video/webm", bytes: 60_000_000 })
    expect(tooBig.statusCode).toBe(400)
  })

  it("lets an unfinished upload be tried again", async () => {
    const ctx = await setup()
    const id = await ctx.started()
    await ctx.upload(id)
    const row = ctx.db.rows.get(id)!
    expect(recordingStatus(row)).toBe("uploading")
    row.recording_requested_at = new Date(Date.now() - UPLOAD_STALE_MS - 1000).toISOString()
    expect(recordingStatus(row)).toBe("failed")

    const again = await ctx.upload(id, { mediaType: "video/mp4", bytes: 1000 })
    expect(again.json().uploadUrl).toContain(`${id}.mp4`)
  })

  it("records the recording in the consent, and shares it only with the results", async () => {
    const ctx = await setup()
    const id = await ctx.started("verification", { shareResults: false, shareRecording: true })
    expect(ctx.db.rows.get(id)).toMatchObject({ share_results: false, share_recording: false })
    const kinds = Object.fromEntries(ctx.db.consents.map((c) => [c.kind, c.granted]))
    expect(kinds).toMatchObject({
      interview: true,
      interview_recording: true,
      interview_share_results: false,
      interview_share_recording: false,
    })
    expect(ctx.db.consents.every((c) => c.version === INTERVIEW_CONSENT_VERSION)).toBe(true)

    // A practice interview has no recording consent.
    const before = ctx.db.consents.length
    await ctx.started("practice")
    expect(ctx.db.consents.slice(before).map((c) => c.kind)).toEqual(["interview"])
  })
})

describe("sharing choices (5.5)", () => {
  it("changes what recruiters see and records each change", async () => {
    const ctx = await setup()
    const id = await ctx.started("verification", { shareResults: true, shareRecording: false })
    const before = ctx.db.consents.length

    const on = await ctx.share(id, { shareRecording: true })
    expect(on.json().interview).toMatchObject({ shareResults: true, shareRecording: true })
    expect(ctx.db.consents.slice(before)).toMatchObject([
      { kind: "interview_share_recording", granted: true },
    ])

    // Not sharing the results stops sharing the recording too.
    const off = await ctx.share(id, { shareResults: false })
    expect(off.json().interview).toMatchObject({ shareResults: false, shareRecording: false })
    expect(ctx.db.consents.slice(before + 1).map((c) => [c.kind, c.granted])).toEqual([
      ["interview_share_results", false],
      ["interview_share_recording", false],
    ])

    // The recording can't be shared on its own.
    const alone = await ctx.share(id, { shareRecording: true })
    expect(alone.json().interview.shareRecording).toBe(false)
    expect((await ctx.share(id, {})).statusCode).toBe(400)
  })

  it("has nothing to share for practice", async () => {
    const ctx = await setup()
    const id = await ctx.started("practice")
    expect((await ctx.share(id, { shareResults: true })).json()).toEqual({ error: "not_shareable" })
  })
})

describe("deleting recordings after 30 days (5.5)", () => {
  it("runs only with Vercel Cron's secret and deletes what is past its time", async () => {
    const ctx = await setup()
    const old = await ctx.started()
    const fresh = await ctx.started()
    for (const id of [old, fresh]) {
      await ctx.upload(id)
      ctx.files.files.set(`${CANDIDATE}/${id}.webm`, 1000)
      await ctx.saved(id)
    }
    ctx.db.rows.get(old)!.recording_saved_at = new Date(Date.now() - 31 * DAY).toISOString()

    expect((await ctx.cron()).statusCode).toBe(401)
    expect((await ctx.cron("Bearer wrong")).statusCode).toBe(401)
    const res = await ctx.cron(`Bearer ${CRON_SECRET}`)
    expect(res.json()).toEqual({ deleted: 1, snapshots: 0 })
    expect(ctx.files.removed).toEqual([`${CANDIDATE}/${old}.webm`])
    expect(ctx.db.rows.get(old)!.recording_status).toBe("deleted")
    expect(ctx.db.rows.get(fresh)!.recording_status).toBe("ready")

    const detail = await ctx.app.inject({ url: `/me/interviews/${old}`, headers: await ctx.as() })
    expect(detail.json().interview.recording).toMatchObject({ status: "deleted", url: null })
    expect((await ctx.cron(`Bearer ${CRON_SECRET}`)).json()).toEqual({ deleted: 0, snapshots: 0 })
  })

  it("is off without a secret", async () => {
    const ctx = await setup({})
    expect((await ctx.cron("Bearer anything")).statusCode).toBe(503)
  })
})

import { beforeAll, describe, expect, it } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import { memoryApplications } from "../../testing/applications.js"
import { CANDIDATE, fakeAdmin, OTHER, testAuth } from "../../testing/helpers.js"
import { memoryInterviews, memoryRecordingFiles } from "../../testing/interviews.js"
import { SCORE_SKILLS } from "../../shared/interviews.js"
import { jobInterviewTaken } from "../interviews/jobs.js"
import { memoryPostings } from "../../testing/postings.js"
import { memoryRecruiters } from "../../testing/recruiters.js"

const ADA = "a0000000-0000-4000-8000-000000000001"
const PEOPLE = { [ADA]: { full_name: "Ada Lovelace", email: "ada@acme.example" } }
const ROLES = { [ADA]: "recruiter", [CANDIDATE]: "candidate", [OTHER]: "candidate" }
const JOB_ID = "1f0f1c4e-8a9b-4c3d-9e2f-1a2b3c4d5e6f"
const CV = "2f0f1c4e-8a9b-4c3d-9e2f-1a2b3c4d5e6f"
const OTHER_CV = "3f0f1c4e-8a9b-4c3d-9e2f-1a2b3c4d5e6f"

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

async function setup(options: { requireInterview?: boolean } = {}) {
  const recruiters = memoryRecruiters(PEOPLE)
  const postings = memoryPostings()

  // The company and its published job, then the app wired to them.
  const ada = await auth.bearer(ADA, { email: "ada@acme.example" })
  const companyId = await recruiters.store.createCompany(ADA, "acme.example", {
    name: "Acme",
    website: "https://acme.example",
    website_domain: "acme.example",
    domain_matches: true,
    country: "AE",
    about: null,
  })
  const posting = await postings.store.create(companyId, ADA, {
    title: "Junior Data Analyst",
    employment_type: "full_time",
    field: "data_ai",
    seniority: "entry",
    country: "AE",
    city: "Dubai",
    remote: false,
    salary_min: null,
    salary_max: null,
    salary_currency: null,
    salary_period: null,
    description: "x".repeat(120),
    deadline: null,
    screening_questions: ["Can you start in January?"],
    require_interview: options.requireInterview ?? false,
  })
  const interviews = memoryInterviews()
  interviews.jobs.set(JOB_ID, {
    title: "Junior Data Analyst",
    company: "Acme",
    description: "Write SQL.",
    postingId: posting.id,
  })
  const db = memoryApplications({
    postings: [
      {
        id: posting.id,
        jobId: JOB_ID,
        companyId,
        title: posting.title,
        companyName: "Acme",
        questions: posting.screening_questions,
        open: true,
        requireInterview: options.requireInterview ?? false,
      },
    ],
    cvVersions: { [CV]: CANDIDATE, [OTHER_CV]: OTHER },
    candidates: {
      [CANDIDATE]: {
        full_name: "Nia Candidate",
        email: "nia@example.test",
        phone: "+91 98765 43210",
      },
    },
    matching: { [CANDIDATE]: CV },
    // As public.application_create finds it (5.7).
    takenInterview: async (userId, postingId) =>
      [...interviews.rows.values()].find(
        (r) =>
          r.candidate_id === userId &&
          r.kind === "job" &&
          r.posting_id === postingId &&
          jobInterviewTaken(r)
      )?.id ?? null,
  })
  const recordings = memoryRecordingFiles()
  const live = await buildApp(readEnv({ NODE_ENV: "test", AI_SERVICE_URL: "http://ai.test" }), {
    verifyToken: auth.verifyToken,
    supabaseAdmin: fakeAdmin(ROLES),
    recruiterStore: recruiters.store,
    postingStore: postings.store,
    applicationStore: db.store,
    interviewStore: interviews.store,
    recordingFiles: recordings.gateway,
  })
  const approve = () => {
    recruiters.companies.get(companyId)!.status = "approved"
  }
  const nia = await auth.bearer(CANDIDATE)
  const apply = (body: Record<string, unknown>, headers = nia) =>
    live.inject({ method: "POST", url: "/me/applications", headers, payload: body })
  return { app: live, db, ada, nia, posting, approve, apply, interviews }
}

/** A scored, ended interview of Nia's (5.4). */
async function scoredInterview(
  interviews: ReturnType<typeof memoryInterviews>,
  options: {
    kind: "practice" | "verification" | "job"
    share: boolean
    score: number
    shareRecording?: boolean
    status?: "completed" | "abandoned"
  }
) {
  const job = options.kind === "job"
  const id = await interviews.store.create({
    userId: CANDIDATE,
    kind: options.kind,
    track: job ? "job" : "technical",
    jobId: job ? JOB_ID : null,
    room: `room-${Math.random()}`,
    keyHash: "0".repeat(64),
    shareResults: options.share,
    shareRecording: options.shareRecording ?? false,
  })
  await interviews.store.markStarted(id, "test")
  await interviews.store.finish(id, {
    status: options.status ?? "completed",
    transcript: [{ role: "candidate", text: "My answer.", at: 3 }],
    durationS: 700,
    reason: "finished_by_lynx",
  })
  const skills = Object.keys(SCORE_SKILLS[job ? "job" : "technical"]).map((skill) => ({
    skill,
    score: options.score / 20,
    evidence: null,
    note: "Why.",
  }))
  await interviews.store.saveScore(id, {
    status: "done",
    score: options.score,
    scorecard: {
      overall: options.score,
      skills,
      strengths: ["Private coaching"],
      improvements: [],
      questions: [],
      model: "test",
      rubric: "2026-12-07",
    },
  })
  return id
}

const GOOD = { jobId: JOB_ID, cvVersionId: CV, answers: ["Yes, from 5 January."], note: null }

describe("applying", () => {
  it("shows what applying needs, then applies once", async () => {
    const { app, nia, apply } = await setup()
    const ctx = await app.inject({ url: `/me/applications/apply/${JOB_ID}`, headers: nia })
    expect(ctx.json()).toMatchObject({
      job: {
        title: "Junior Data Analyst",
        company: "Acme",
        screeningQuestions: ["Can you start in January?"],
        open: true,
      },
      cvVersions: [{ id: CV, usedForMatching: true }],
      existing: null,
    })

    expect((await apply(GOOD)).statusCode).toBe(201)
    const again = await apply(GOOD)
    expect(again.statusCode).toBe(409)
    expect(again.json().error).toBe("already_applied")

    const mine = await app.inject({ url: "/me/applications", headers: nia })
    expect(mine.json().applications).toMatchObject([
      {
        stage: "new",
        job: { title: "Junior Data Analyst", company: "Acme", jobId: JOB_ID, open: true },
      },
    ])
  })

  it("refuses someone else's CV, missing answers and unknown jobs", async () => {
    const { apply } = await setup()
    expect((await apply({ ...GOOD, cvVersionId: OTHER_CV })).statusCode).toBe(422)
    expect((await apply({ ...GOOD, answers: [] })).statusCode).toBe(422)
    expect((await apply({ ...GOOD, jobId: crypto.randomUUID() })).statusCode).toBe(404)
    expect((await apply({ ...GOOD, note: "x".repeat(1001) })).statusCode).toBe(400)
  })

  it("lets candidates withdraw while the application is open", async () => {
    const { app, nia, apply } = await setup()
    const id = (await apply(GOOD)).json().id
    const withdraw = () =>
      app.inject({ method: "POST", url: `/me/applications/${id}/withdraw`, headers: nia })
    expect((await withdraw()).statusCode).toBe(200)
    expect((await withdraw()).statusCode).toBe(409)
  })

  it("is for candidates only", async () => {
    const { apply, ada } = await setup()
    expect((await apply(GOOD, ada)).statusCode).toBe(403)
  })
})

describe("the recruiter's pipeline", () => {
  it("is closed until the company is approved", async () => {
    const { app, ada, posting, apply } = await setup()
    await apply(GOOD)
    const res = await app.inject({
      url: `/recruiter/jobs/${posting.id}/applications`,
      headers: ada,
    })
    expect(res.statusCode).toBe(403)
    expect(res.json().error).toBe("company_not_approved")
  })

  it("lists applicants, shows the full profile and moves them through stages", async () => {
    const { app, ada, posting, apply, approve, db } = await setup()
    approve()
    const id = (await apply(GOOD)).json().id
    const list = await app.inject({
      url: `/recruiter/jobs/${posting.id}/applications`,
      headers: ada,
    })
    expect(list.json()).toMatchObject({
      job: { title: "Junior Data Analyst" },
      applications: [{ id, stage: "new", candidate: { name: "Nia Candidate" } }],
    })

    const details = await app.inject({ url: `/recruiter/applications/${id}`, headers: ada })
    expect(details.json().application).toMatchObject({
      contact: { email: "nia@example.test", phone: "+91 98765 43210", phoneIsWhatsapp: true },
      answers: [{ question: "Can you start in January?", answer: "Yes, from 5 January." }],
      cv: { fileName: "cv.pdf" },
      history: [{ kind: "applied", byCandidate: true }],
    })

    // No shared interview yet.
    expect(details.json().application.interview).toBeNull()

    const move = await app.inject({
      method: "POST",
      url: `/recruiter/applications/${id}/stage`,
      headers: ada,
      payload: { stage: "shortlisted" },
    })
    expect(move.json()).toEqual({ id, stage: "shortlisted" })
    expect(db.events.at(-1)).toMatchObject({ kind: "stage", stage: "shortlisted", actor: ADA })

    const bad = await app.inject({
      method: "POST",
      url: `/recruiter/applications/${id}/stage`,
      headers: ada,
      payload: { stage: "interview" },
    })
    expect(bad.statusCode).toBe(400)
  })

  it("can't move a withdrawn application", async () => {
    const { app, ada, nia, apply, approve } = await setup()
    approve()
    const id = (await apply(GOOD)).json().id
    await app.inject({ method: "POST", url: `/me/applications/${id}/withdraw`, headers: nia })
    const move = await app.inject({
      method: "POST",
      url: `/recruiter/applications/${id}/stage`,
      headers: ada,
      payload: { stage: "hired" },
    })
    expect(move.statusCode).toBe(404)
  })
})

describe("interview results for recruiters (5.4)", () => {
  it("shows the badge and scores of a shared verification interview, nothing else", async () => {
    const { app, ada, apply, approve, interviews } = await setup()
    approve()
    const id = (await apply(GOOD)).json().id
    const details = async () =>
      (await app.inject({ url: `/recruiter/applications/${id}`, headers: ada })).json().application
        .interview

    // Practice and unshared verification interviews stay private.
    await scoredInterview(interviews, { kind: "practice", share: false, score: 90 })
    await scoredInterview(interviews, { kind: "verification", share: false, score: 90 })
    expect(await details()).toBeNull()

    await scoredInterview(interviews, { kind: "verification", share: true, score: 80 })
    const shared = await details()
    expect(shared).toMatchObject({ track: "technical", score: 80 })
    expect(shared.verifiedUntil).not.toBeNull()
    expect(shared.skills[1]).toEqual({ skill: "knowledge", label: "Field knowledge", score: 4 })
    // Scores only: no transcript, quotes or coaching.
    expect(JSON.stringify(shared)).not.toMatch(/My answer|Private coaching|Why\./)
    expect(shared.recordingUrl).toBeNull()
  })

  it("links the recording only when the candidate shares it (5.5)", async () => {
    const { app, ada, apply, approve, interviews } = await setup()
    approve()
    const id = (await apply(GOOD)).json().id
    const details = async () =>
      (await app.inject({ url: `/recruiter/applications/${id}`, headers: ada })).json().application
        .interview
    const iv = await scoredInterview(interviews, {
      kind: "verification",
      share: true,
      shareRecording: true,
      score: 80,
    })
    // Not uploaded yet: nothing to watch.
    expect((await details()).recordingUrl).toBeNull()
    const path = `${CANDIDATE}/${iv}.webm`
    await interviews.store.requestRecording(iv, { path, mediaType: "video/webm", bytes: 100 })
    await interviews.store.saveRecording(iv, { status: "ready", bytes: 100 })
    expect((await details()).recordingUrl).toBe(`https://storage.test/play/${path}?expires=3600`)

    // The candidate stops sharing the recording.
    interviews.rows.get(iv)!.share_recording = false
    expect((await details()).recordingUrl).toBeNull()
  })

  it("shows proctoring's summary, holds the badge, and drops upheld interviews (5.6)", async () => {
    const { app, ada, apply, approve, interviews } = await setup()
    approve()
    const id = (await apply(GOOD)).json().id
    const details = async () =>
      (await app.inject({ url: `/recruiter/applications/${id}`, headers: ada })).json().application
        .interview
    const earlier = await scoredInterview(interviews, {
      kind: "verification",
      share: true,
      score: 60,
    })
    Object.assign(interviews.rows.get(earlier)!, {
      integrity: "clear",
      ended_at: new Date(Date.now() - 86_400_000).toISOString(),
    })
    expect(await details()).toMatchObject({ score: 60, integrity: "clear" })
    const iv = await scoredInterview(interviews, { kind: "verification", share: true, score: 80 })
    const row = interviews.rows.get(iv)!

    row.integrity = "needs_review"
    expect(await details()).toMatchObject({
      score: 80,
      integrity: "under_review",
      verifiedUntil: null,
    })
    // Never the flags themselves.
    expect(JSON.stringify(await details())).not.toMatch(/several_faces|phone|snapshot/)

    Object.assign(row, {
      integrity_review: "cleared",
      integrity_reviewed_at: "2026-12-08T10:00:00Z",
    })
    const cleared = await details()
    expect(cleared.integrity).toBe("cleared")
    expect(cleared.verifiedUntil).not.toBeNull()

    // Upheld: that interview isn't shared at all; the earlier one shows instead.
    Object.assign(row, { integrity_review: "upheld", integrity_review_note: "Someone helped." })
    expect(await details()).toMatchObject({ score: 60, integrity: "clear" })
  })
})

describe("job interviews (5.7)", () => {
  it("asks for the job's interview before applying, then sends its scores with the application", async () => {
    const { app, ada, nia, apply, approve, interviews } = await setup({ requireInterview: true })
    approve()
    const context = async () =>
      (await app.inject({ url: `/me/applications/apply/${JOB_ID}`, headers: nia })).json()
    expect(await context()).toMatchObject({ job: { requireInterview: true }, jobInterview: null })
    const refused = await apply(GOOD)
    expect(refused.statusCode).toBe(409)
    expect(refused.json().error).toBe("interview_required")

    // Practice for the job doesn't count; the job's own interview does.
    await scoredInterview(interviews, { kind: "practice", share: false, score: 95 })
    expect((await apply(GOOD)).json().error).toBe("interview_required")
    const taken = await scoredInterview(interviews, {
      kind: "job",
      share: false,
      score: 80,
      status: "abandoned",
    })
    expect((await context()).jobInterview).toEqual({ id: taken, status: "abandoned", taken: true })
    const applied = await apply(GOOD)
    expect(applied.statusCode).toBe(201)

    const details = (
      await app.inject({ url: `/recruiter/applications/${applied.json().id}`, headers: ada })
    ).json().application
    expect(details.interview).toBeNull()
    expect(details.jobInterview).toMatchObject({
      status: "abandoned",
      scoreStatus: "done",
      score: 80,
      integrity: null,
    })
    expect(details.jobInterview.skills[1]).toEqual({
      skill: "role_knowledge",
      label: "Knowledge for the role",
      score: 4,
    })
    // Scores and the summary only: no transcript, quotes, coaching or recording.
    expect(JSON.stringify(details.jobInterview)).not.toMatch(
      /My answer|Private coaching|Why\.|http/
    )
  })

  it("shows nothing of a job interview whose flags the Hyperlynx team upheld", async () => {
    const { app, ada, apply, approve, interviews } = await setup({ requireInterview: true })
    approve()
    const taken = await scoredInterview(interviews, { kind: "job", share: false, score: 80 })
    const id = (await apply(GOOD)).json().id
    const details = async () =>
      (await app.inject({ url: `/recruiter/applications/${id}`, headers: ada })).json().application
        .jobInterview
    await interviews.store.setIntegrity(taken, "needs_review")
    expect((await details()).integrity).toBe("under_review")
    await interviews.store.reviewIntegrity(taken, {
      decision: "upheld",
      note: "Someone else",
      by: ADA,
    })
    expect(await details()).toBeNull()
  })
})

describe("notifications", () => {
  it("lists, counts and marks them read", async () => {
    const { app, nia, db } = await setup()
    db.notify(CANDIDATE, "You're shortlisted for Junior Data Analyst")
    const list = await app.inject({ url: "/me/notifications", headers: nia })
    expect(list.json()).toMatchObject({
      unread: 1,
      notifications: [
        {
          title: "You're shortlisted for Junior Data Analyst",
          read: false,
          href: "/app/applications",
        },
      ],
    })
    await app.inject({ method: "POST", url: "/me/notifications/read", headers: nia })
    const count = await app.inject({ url: "/me/notifications/unread", headers: nia })
    expect(count.json()).toEqual({ unread: 0 })
  })
})

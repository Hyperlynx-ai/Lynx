import { beforeAll, describe, expect, it, vi } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import { CANDIDATE, fakeAdmin, testAuth, usage } from "../../testing/helpers.js"
import { memoryPostings } from "../../testing/postings.js"
import { memoryRecruiters } from "../../testing/recruiters.js"
import type { AiClient } from "../ai/client.js"

const ADA = "a0000000-0000-4000-8000-000000000001"
const CY = "a0000000-0000-4000-8000-000000000003"
const PEOPLE = {
  [ADA]: { full_name: "Ada Lovelace", email: "ada@acme.example" },
  [CY]: { full_name: "Cy Ng", email: "cy@other.example" },
}
const ROLES = { [ADA]: "recruiter", [CY]: "recruiter", [CANDIDATE]: "candidate" }

const JOB = {
  title: "Junior Data Analyst",
  employmentType: "full_time",
  field: "data_ai",
  seniority: "entry",
  country: "AE",
  city: "Dubai",
  remote: false,
  salaryMin: 8000,
  salaryMax: 10000,
  salaryCurrency: "AED",
  salaryPeriod: "month",
  description: "Short.",
  deadline: null,
  screeningQuestions: ["Do you hold a UAE work permit?"],
  requireInterview: true,
}
const LONG = "You will turn shipment data into weekly reports for the operations team. ".repeat(3)

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

async function setup() {
  const recruiters = memoryRecruiters(PEOPLE)
  const postings = memoryPostings()
  const call = vi.fn(async (_task: string, _path: string, body: unknown) => ({
    description: `Draft for ${(body as { title: string }).title}`,
    left_out: ["an age limit"],
    usage: usage("job_draft"),
  }))
  const app = await buildApp(readEnv({ NODE_ENV: "test", AI_SERVICE_URL: "http://ai.test" }), {
    verifyToken: auth.verifyToken,
    supabaseAdmin: fakeAdmin(ROLES),
    recruiterStore: recruiters.store,
    postingStore: postings.store,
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
  const approve = () => {
    recruiters.companies.get(companyId)!.status = "approved"
  }
  const create = async (payload: Record<string, unknown> = JOB) =>
    app.inject({ method: "POST", url: "/recruiter/jobs", headers: await as(ADA), payload })
  return { app, as, postings, approve, call, create }
}

describe("job postings", () => {
  it("lets a pending company draft but not publish", async () => {
    const { app, as, create } = await setup()
    const created = await create()
    expect(created.statusCode).toBe(201)
    expect(created.json().job).toMatchObject({
      status: "draft",
      salaryText: "AED 8,000–10,000 a month",
      screeningQuestions: ["Do you hold a UAE work permit?"],
      requireInterview: true,
    })
    const list = await app.inject({ url: "/recruiter/jobs", headers: await as(ADA) })
    expect(list.json()).toMatchObject({
      canPublish: false,
      jobs: [{ title: "Junior Data Analyst", applicants: 0 }],
    })
    const publish = await app.inject({
      method: "POST",
      url: `/recruiter/jobs/${created.json().job.id}/status`,
      headers: await as(ADA),
      payload: { status: "published" },
    })
    expect(publish.statusCode).toBe(403)
    expect(publish.json().error).toBe("company_not_approved")
  })

  it("publishes once approved with a full description, then closes and reopens", async () => {
    const { app, as, approve, create } = await setup()
    approve()
    const id = (await create()).json().job.id
    const status = async (s: string) =>
      app.inject({
        method: "POST",
        url: `/recruiter/jobs/${id}/status`,
        headers: await as(ADA),
        payload: { status: s },
      })
    const put = async (payload: Record<string, unknown>) =>
      app.inject({ method: "PUT", url: `/recruiter/jobs/${id}`, headers: await as(ADA), payload })

    const short = await status("published")
    expect(short.statusCode).toBe(422)
    expect(short.json().problems).toEqual(["description_too_short"])

    await put({ ...JOB, description: LONG })
    const live = await status("published")
    expect(live.json().job).toMatchObject({ status: "published" })
    expect(live.json().job.jobId).toBeTruthy()

    // Edits to a live job must keep it publishable.
    expect((await put(JOB)).statusCode).toBe(422)

    expect((await status("closed")).json().job.status).toBe("closed")
    expect((await status("published")).json().job.status).toBe("published")
    const del = await app.inject({
      method: "DELETE",
      url: `/recruiter/jobs/${id}`,
      headers: await as(ADA),
    })
    expect(del.statusCode).toBe(409)
  })

  it("deletes drafts, and keeps other recruiters out", async () => {
    const { app, as, create } = await setup()
    const id = (await create()).json().job.id
    const other = await app.inject({ url: `/recruiter/jobs/${id}`, headers: await as(CY) })
    expect(other.statusCode).toBe(404) // Cy has no company
    const del = await app.inject({
      method: "DELETE",
      url: `/recruiter/jobs/${id}`,
      headers: await as(ADA),
    })
    expect(del.statusCode).toBe(200)
    const gone = await app.inject({ url: `/recruiter/jobs/${id}`, headers: await as(ADA) })
    expect(gone.statusCode).toBe(404)
  })

  it("validates the form", async () => {
    const { create } = await setup()
    for (const bad of [
      { ...JOB, country: null },
      { ...JOB, salaryMax: 10 },
      { ...JOB, employmentType: "scholarship" },
      { ...JOB, screeningQuestions: ["One question?", "Two question?", "Three q?", "Four q?"] },
    ]) {
      expect((await create(bad)).statusCode).toBe(400)
    }
  })

  it("drafts a description with Lynx, with the company's details", async () => {
    const { app, as, call } = await setup()
    const res = await app.inject({
      method: "POST",
      url: "/recruiter/jobs/draft-description",
      headers: await as(ADA),
      payload: {
        title: "Junior Data Analyst",
        employmentType: "full_time",
        field: "data_ai",
        seniority: "entry",
        country: "AE",
        city: "Dubai",
        remote: false,
        salary: null,
        notes: "SQL and Power BI.",
      },
    })
    expect(res.json()).toEqual({
      description: "Draft for Junior Data Analyst",
      leftOut: ["an age limit"],
    })
    expect(call).toHaveBeenCalledWith(
      "job_draft",
      "/v1/jobs/draft",
      expect.objectContaining({
        company: "Acme",
        company_about: "We move boxes.",
        field: "Data and AI",
        location: "Dubai, United Arab Emirates",
        notes: "SQL and Power BI.",
      }),
      ADA,
      expect.anything()
    )
  })

  it("is for recruiters only", async () => {
    const { app } = await setup()
    const res = await app.inject({ url: "/recruiter/jobs", headers: await auth.bearer(CANDIDATE) })
    expect(res.statusCode).toBe(403)
  })
})

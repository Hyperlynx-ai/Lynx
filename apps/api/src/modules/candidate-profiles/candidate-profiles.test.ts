import { beforeAll, describe, expect, it } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import { PROFILE_VIEWS_PER_DAY } from "../../shared/search.js"
import { memoryProfiles, poolPerson } from "../../testing/candidate-profiles.js"
import { CANDIDATE, fakeAdmin, testAuth } from "../../testing/helpers.js"
import { memoryPostings } from "../../testing/postings.js"
import { memoryRecruiters } from "../../testing/recruiters.js"

const ADA = "a0000000-0000-4000-8000-000000000001"
const BEA = "a0000000-0000-4000-8000-000000000002"
const CY = "a0000000-0000-4000-8000-000000000003"
const PEOPLE = {
  [ADA]: { full_name: "Ada Lovelace", email: "ada@acme.example" },
  [BEA]: { full_name: "Bea Lee", email: "bea@acme.example" },
  [CY]: { full_name: "Cy Ng", email: "cy@other.example" },
}
const ROLES = {
  [ADA]: "recruiter",
  [BEA]: "recruiter",
  [CY]: "recruiter",
  [CANDIDATE]: "candidate",
}

const NIA = poolPerson(1, { full_name: "Nia van der Berg", short_name: "Nia B." })
const OLI = poolPerson(2, { full_name: "Oli", short_name: "Oli", show_contact: true })
const UNKNOWN = "c0000000-0000-4000-8000-000000009999"

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

const FIELDS = {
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
}

async function setup(
  options: { approved?: boolean; people?: ReturnType<typeof poolPerson>[] } = {}
) {
  const recruiters = memoryRecruiters(PEOPLE)
  const postings = memoryPostings()
  const companyOf = (userId: string) => {
    const member = recruiters.members.get(userId)
    const company = member ? recruiters.companies.get(member.company_id) : undefined
    return company?.status === "approved" ? company.id : null
  }
  const profiles = memoryProfiles({
    people: options.people ?? [NIA, OLI],
    companyOf,
    postings: () =>
      [...postings.rows.values()].map((p) => ({
        id: p.id,
        company_id: p.company_id,
        title: p.title,
        open: p.status === "published",
      })),
  })
  const app = await buildApp(readEnv({ NODE_ENV: "test" }), {
    verifyToken: auth.verifyToken,
    supabaseAdmin: fakeAdmin(ROLES),
    recruiterStore: recruiters.store,
    postingStore: postings.store,
    profileStore: profiles.store,
  })
  const as = async (id: string) =>
    auth.bearer(id, { email: PEOPLE[id as keyof typeof PEOPLE].email })
  for (const [who, name, website] of [
    [ADA, "Acme", "acme.example"],
    [CY, "Other", "other.example"],
  ] as const) {
    await app.inject({
      method: "POST",
      url: "/recruiter/company",
      headers: await as(who),
      payload: { name, website, country: "AE", about: "We move boxes." },
    })
  }
  const [acme, other] = [...recruiters.companies.values()]
  // Bea is Ada's colleague at Acme.
  recruiters.members.set(BEA, {
    company_id: acme!.id,
    company_role: "member",
    created_at: new Date().toISOString(),
  })
  if (options.approved !== false) {
    acme!.status = "approved"
    other!.status = "approved"
  }
  const job = await postings.store.create(acme!.id, ADA, { title: "Frontend Engineer", ...FIELDS })
  await postings.store.setStatus(acme!.id, job.id, "published")
  const draft = await postings.store.create(acme!.id, ADA, { title: "Draft role", ...FIELDS })
  const call = async (method: string, url: string, who = ADA, payload?: unknown) =>
    app.inject({ method: method as "GET", url, headers: await as(who), payload: payload as never })
  return { app, call, profiles, acme: acme!, job, draft }
}

describe("full candidate profiles", () => {
  it("shows the full profile, takes one view and keeps hidden contact details hidden", async () => {
    const { call, profiles } = await setup()
    const res = await call("GET", `/recruiter/candidates/${NIA.candidate_id}`)

    expect(res.statusCode).toBe(200)
    const profile = res.json().profile
    expect(profile).toMatchObject({
      candidateId: NIA.candidate_id,
      name: "Nia van der Berg",
      headline: "Frontend developer",
      contact: null,
      cv: { version: 1, fileName: "cv.pdf", data: { basics: { name: "Person" } } },
      interview: null,
      applications: [],
      invites: [],
      shortlists: [],
      view: { counted: true, applicant: false },
      quota: { used: 1, limit: PROFILE_VIEWS_PER_DAY },
    })
    expect(profile.jobs.map((j: { title: string }) => j.title)).toEqual(["Frontend Engineer"])
    expect(profiles.views).toHaveLength(1)

    const again = (await call("GET", `/recruiter/candidates/${NIA.candidate_id}`)).json().profile
    expect(again.view.counted).toBe(false)
    expect(again.quota.used).toBe(1)
  })

  it("shows contact details the candidate shares, and those of applicants to the company", async () => {
    const { call, profiles, acme, job } = await setup()
    const oli = (await call("GET", `/recruiter/candidates/${OLI.candidate_id}`)).json().profile
    expect(oli.contact).toEqual({
      email: OLI.email,
      phone: OLI.phone,
      phoneIsWhatsapp: false,
    })

    profiles.applications.push({
      company_id: acme.id,
      candidate_id: NIA.candidate_id,
      posting_id: job.id,
      title: "Frontend Engineer",
    })
    const nia = (await call("GET", `/recruiter/candidates/${NIA.candidate_id}`)).json().profile
    expect(nia.contact?.email).toBe(NIA.email)
    expect(nia.view).toEqual({ counted: false, applicant: true })
    expect(nia.applications).toMatchObject([{ jobTitle: "Frontend Engineer", stage: "new" }])
  })

  it("refuses a new profile past the daily limit, with when the next view frees up", async () => {
    const crowd = Array.from({ length: PROFILE_VIEWS_PER_DAY + 1 }, (_, i) => poolPerson(i + 1))
    const { call } = await setup({ people: crowd })
    for (const person of crowd.slice(0, PROFILE_VIEWS_PER_DAY)) {
      expect((await call("GET", `/recruiter/candidates/${person.candidate_id}`)).statusCode).toBe(
        200
      )
    }

    const refused = await call("GET", `/recruiter/candidates/${crowd.at(-1)!.candidate_id}`)
    expect(refused.statusCode).toBe(429)
    expect(refused.json()).toMatchObject({
      error: "view_limit",
      quota: { used: PROFILE_VIEWS_PER_DAY, limit: PROFILE_VIEWS_PER_DAY },
    })
    expect(refused.json().quota.nextFreeAt).toEqual(expect.any(String))
    // Profiles opened today stay open.
    expect((await call("GET", `/recruiter/candidates/${crowd[0]!.candidate_id}`)).statusCode).toBe(
      200
    )

    const quota = (await call("GET", "/recruiter/candidates/views")).json().quota
    expect(quota).toMatchObject({ used: PROFILE_VIEWS_PER_DAY, limit: PROFILE_VIEWS_PER_DAY })
  })

  it("counts views per recruiter, not per company", async () => {
    const { call } = await setup()
    await call("GET", `/recruiter/candidates/${NIA.candidate_id}`)
    const bea = (await call("GET", `/recruiter/candidates/${NIA.candidate_id}`, BEA)).json()
    expect(bea.profile.quota.used).toBe(1)
    expect(bea.profile.view.counted).toBe(true)
  })

  it("finds nobody who isn't listed, and nothing for companies awaiting approval", async () => {
    const { call } = await setup()
    expect((await call("GET", `/recruiter/candidates/${UNKNOWN}`)).statusCode).toBe(404)

    const pending = await setup({ approved: false })
    const res = await pending.call("GET", `/recruiter/candidates/${NIA.candidate_id}`)
    expect(res.statusCode).toBe(403)
    expect(res.json()).toEqual({ error: "company_not_approved" })
    expect(pending.profiles.views).toHaveLength(0)
  })

  it("is for recruiters only", async () => {
    const { app } = await setup()
    const res = await app.inject({
      method: "GET",
      url: `/recruiter/candidates/${NIA.candidate_id}`,
      headers: await auth.bearer(CANDIDATE),
    })
    expect(res.statusCode).toBe(403)
  })
})

describe("invitations to apply", () => {
  it("invites a candidate once per job, to open jobs of the company only", async () => {
    const { call, job, draft } = await setup()
    const url = `/recruiter/candidates/${NIA.candidate_id}/invites`

    const res = await call("POST", url, ADA, { postingId: job.id })
    expect(res.statusCode).toBe(201)
    const again = await call("POST", url, BEA, { postingId: job.id })
    expect(again.statusCode).toBe(409)
    expect(again.json()).toEqual({ error: "already_invited" })
    expect((await call("POST", url, ADA, { postingId: draft.id })).json()).toEqual({
      error: "job_not_open",
    })
    expect((await call("POST", url, CY, { postingId: job.id })).statusCode).toBe(409)
    const unknown = await call("POST", `/recruiter/candidates/${UNKNOWN}/invites`, ADA, {
      postingId: job.id,
    })
    expect(unknown.statusCode).toBe(404)

    const profile = (await call("GET", `/recruiter/candidates/${NIA.candidate_id}`)).json().profile
    expect(profile.invites).toMatchObject([{ postingId: job.id, jobTitle: "Frontend Engineer" }])
  })
})

describe("shortlists", () => {
  it("are shared by the company's recruiters and read live", async () => {
    const { call, profiles } = await setup()
    const created = await call("POST", "/recruiter/shortlists", ADA, {
      name: "  Frontend  ",
      candidateId: NIA.candidate_id,
    })
    expect(created.statusCode).toBe(201)
    const list = created.json().shortlist
    expect(list).toMatchObject({ name: "Frontend", candidates: 1 })

    const put = await call(
      "PUT",
      `/recruiter/shortlists/${list.id}/candidates/${OLI.candidate_id}`,
      BEA
    )
    expect(put.json()).toEqual({ added: true })
    const twice = await call(
      "PUT",
      `/recruiter/shortlists/${list.id}/candidates/${OLI.candidate_id}`
    )
    expect(twice.json()).toEqual({ added: false })
    expect(
      (await call("PUT", `/recruiter/shortlists/${list.id}/candidates/${UNKNOWN}`)).statusCode
    ).toBe(404)

    const page = (await call("GET", `/recruiter/shortlists/${list.id}`, BEA)).json().shortlist
    expect(page.candidates.map((c: { shortName: string }) => c.shortName)).toEqual([
      "Oli",
      "Nia B.",
    ])
    expect(page.candidates[0]).not.toHaveProperty("fit")

    // Nia stops being findable: she leaves the list's page and count.
    profiles.people.delete(NIA.candidate_id)
    expect((await call("GET", "/recruiter/shortlists")).json().shortlists).toMatchObject([
      { id: list.id, candidates: 1 },
    ])

    const profile = (await call("GET", `/recruiter/candidates/${OLI.candidate_id}`)).json().profile
    expect(profile.shortlists).toEqual([{ id: list.id, name: "Frontend", included: true }])
  })

  it("are private to the company", async () => {
    const { call } = await setup()
    const list = (await call("POST", "/recruiter/shortlists", ADA, { name: "Frontend" })).json()
      .shortlist
    expect((await call("GET", `/recruiter/shortlists/${list.id}`, CY)).statusCode).toBe(404)
    expect(
      (await call("PUT", `/recruiter/shortlists/${list.id}/candidates/${NIA.candidate_id}`, CY))
        .statusCode
    ).toBe(404)
    expect((await call("DELETE", `/recruiter/shortlists/${list.id}`, CY)).statusCode).toBe(404)
    expect((await call("GET", "/recruiter/shortlists", CY)).json().shortlists).toEqual([])
  })

  it("lose candidates and get deleted", async () => {
    const { call } = await setup()
    const list = (
      await call("POST", "/recruiter/shortlists", ADA, {
        name: "Frontend",
        candidateId: NIA.candidate_id,
      })
    ).json().shortlist
    const url = `/recruiter/shortlists/${list.id}/candidates/${NIA.candidate_id}`
    expect((await call("DELETE", url)).json()).toEqual({ ok: true })
    expect((await call("DELETE", url)).statusCode).toBe(404)
    expect((await call("DELETE", `/recruiter/shortlists/${list.id}`)).json()).toEqual({ ok: true })
    expect((await call("GET", `/recruiter/shortlists/${list.id}`)).statusCode).toBe(404)
  })

  it("need a name", async () => {
    const { call } = await setup()
    expect((await call("POST", "/recruiter/shortlists", ADA, { name: "   " })).statusCode).toBe(400)
  })
})

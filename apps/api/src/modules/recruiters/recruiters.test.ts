import { beforeAll, describe, expect, it } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import { CANDIDATE, fakeAdmin, testAuth } from "../../testing/helpers.js"
import { memoryRecruiters } from "../../testing/recruiters.js"
import { hashToken } from "./routes.js"

const ADA = "a0000000-0000-4000-8000-000000000001"
const BO = "a0000000-0000-4000-8000-000000000002"
const CY = "a0000000-0000-4000-8000-000000000003"
const STAFF = "a0000000-0000-4000-8000-000000000009"

const PEOPLE = {
  [ADA]: { full_name: "Ada Lovelace", email: "ada@acme.example", provider: "google" },
  [BO]: { full_name: "Bo Diaz", email: "bo@acme.example" },
  [CY]: { full_name: "Cy Ng", email: "cy@other.example" },
}
const ROLES = {
  [ADA]: "recruiter",
  [BO]: "recruiter",
  [CY]: "recruiter",
  [CANDIDATE]: "candidate",
  [STAFF]: "admin",
}

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

async function setup() {
  const db = memoryRecruiters(PEOPLE)
  const app = await buildApp(readEnv({ NODE_ENV: "test", AI_SERVICE_URL: "http://ai.test" }), {
    verifyToken: auth.verifyToken,
    supabaseAdmin: fakeAdmin(ROLES),
    recruiterStore: db.store,
  })
  const as = async (id: string) =>
    auth.bearer(id, { email: (PEOPLE as Record<string, { email: string }>)[id]?.email })
  return { app, db, as }
}

const ACME = {
  name: "Acme",
  website: "https://www.acme.example/careers",
  country: "AE",
  about: null,
}

describe("recruiter onboarding", () => {
  it("creates a pending company with the domain check, and the creator is its admin", async () => {
    const { app, as } = await setup()
    const res = await app.inject({
      method: "POST",
      url: "/recruiter/company",
      headers: await as(ADA),
      payload: ACME,
    })
    expect(res.statusCode).toBe(201)
    expect(res.json().company).toMatchObject({
      name: "Acme",
      website: "https://www.acme.example/careers",
      websiteDomain: "acme.example",
      emailDomain: "acme.example",
      domainMatches: true,
      status: "pending",
      isAffiliated: false,
    })
    const me = await app.inject({ url: "/recruiter/me", headers: await as(ADA) })
    expect(me.json()).toMatchObject({ role: "admin", company: { name: "Acme" } })
  })

  it("flags a website on another domain without blocking", async () => {
    const { app, as } = await setup()
    const res = await app.inject({
      method: "POST",
      url: "/recruiter/company",
      headers: await as(ADA),
      payload: { ...ACME, website: "acme-group.example" },
    })
    expect(res.statusCode).toBe(201)
    expect(res.json().company.domainMatches).toBe(false)
  })

  it("keeps one company per email domain and points colleagues to an invite", async () => {
    const { app, as } = await setup()
    await app.inject({
      method: "POST",
      url: "/recruiter/company",
      headers: await as(ADA),
      payload: ACME,
    })
    const again = await app.inject({
      method: "POST",
      url: "/recruiter/company",
      headers: await as(BO),
      payload: ACME,
    })
    expect(again.statusCode).toBe(409)
    expect(again.json().error).toBe("domain_taken")
    const me = await app.inject({ url: "/recruiter/me", headers: await as(BO) })
    expect(me.json()).toMatchObject({ company: null, domainTakenBy: "Acme" })
  })

  it("refuses bad websites, personal emails and other roles", async () => {
    const { app, as } = await setup()
    const bad = await app.inject({
      method: "POST",
      url: "/recruiter/company",
      headers: await as(ADA),
      payload: { ...ACME, website: "not a site" },
    })
    expect(bad.statusCode).toBe(400)
    const personal = await app.inject({
      method: "POST",
      url: "/recruiter/company",
      headers: await auth.bearer(ADA, { email: "ada@gmail.com" }),
      payload: ACME,
    })
    expect(personal.statusCode).toBe(422)
    const candidate = await app.inject({
      url: "/recruiter/me",
      headers: await auth.bearer(CANDIDATE),
    })
    expect(candidate.statusCode).toBe(403)
  })

  it("locks the website once the company is approved", async () => {
    const { app, db, as } = await setup()
    const created = await app.inject({
      method: "POST",
      url: "/recruiter/company",
      headers: await as(ADA),
      payload: ACME,
    })
    db.companies.get(created.json().company.id)!.status = "approved"
    const moved = await app.inject({
      method: "PATCH",
      url: "/recruiter/company",
      headers: await as(ADA),
      payload: { ...ACME, website: "elsewhere.example" },
    })
    expect(moved.statusCode).toBe(409)
    const renamed = await app.inject({
      method: "PATCH",
      url: "/recruiter/company",
      headers: await as(ADA),
      payload: { ...ACME, name: "Acme Group", about: "We make anvils." },
    })
    expect(renamed.json().company).toMatchObject({ name: "Acme Group", about: "We make anvils." })
  })
})

describe("invite links", () => {
  async function withCompany() {
    const ctx = await setup()
    await ctx.app.inject({
      method: "POST",
      url: "/recruiter/company",
      headers: await ctx.as(ADA),
      payload: ACME,
    })
    return ctx
  }

  it("lets the company admin invite a colleague on the same domain, who joins with the link", async () => {
    const { app, db, as } = await withCompany()
    const res = await app.inject({
      method: "POST",
      url: "/recruiter/company/invites",
      headers: await as(ADA),
      payload: { email: "Bo@Acme.example" },
    })
    expect(res.statusCode).toBe(201)
    const { token, invite } = res.json()
    expect(invite.email).toBe("bo@acme.example")
    expect(db.invites[0]!.token_hash).toBe(hashToken(token))
    expect(JSON.stringify(db.invites)).not.toContain(token)

    const lookup = await app.inject({
      method: "POST",
      url: "/recruiter/invites/lookup",
      headers: await as(BO),
      payload: { token },
    })
    expect(lookup.json()).toEqual({
      companyName: "Acme",
      email: "bo@acme.example",
      state: "open",
      forYou: true,
    })

    const accept = await app.inject({
      method: "POST",
      url: "/recruiter/invites/accept",
      headers: await as(BO),
      payload: { token },
    })
    expect(accept.statusCode).toBe(200)
    const company = await app.inject({ url: "/recruiter/company", headers: await as(BO) })
    expect(company.json().role).toBe("member")
    expect(company.json().members.map((m: { name: string }) => m.name)).toEqual([
      "Ada Lovelace",
      "Bo Diaz",
    ])
    expect(company.json().invites).toEqual([]) // members don't see invites
  })

  it("refuses invites to other domains and links used by someone else", async () => {
    const { app, as } = await withCompany()
    const other = await app.inject({
      method: "POST",
      url: "/recruiter/company/invites",
      headers: await as(ADA),
      payload: { email: "cy@other.example" },
    })
    expect(other.statusCode).toBe(422)
    const res = await app.inject({
      method: "POST",
      url: "/recruiter/company/invites",
      headers: await as(ADA),
      payload: { email: "bo@acme.example" },
    })
    const { token } = res.json()
    const wrong = await app.inject({
      method: "POST",
      url: "/recruiter/invites/accept",
      headers: await as(CY),
      payload: { token },
    })
    expect(wrong.statusCode).toBe(403)
    const fake = await app.inject({
      method: "POST",
      url: "/recruiter/invites/accept",
      headers: await as(BO),
      payload: { token: "x".repeat(32) },
    })
    expect(fake.statusCode).toBe(404)
  })

  it("only company admins invite, and a new link replaces the old one", async () => {
    const { app, db, as } = await withCompany()
    const first = await app.inject({
      method: "POST",
      url: "/recruiter/company/invites",
      headers: await as(ADA),
      payload: { email: "bo@acme.example" },
    })
    await app.inject({
      method: "POST",
      url: "/recruiter/company/invites",
      headers: await as(ADA),
      payload: { email: "bo@acme.example" },
    })
    expect(db.invites).toHaveLength(1)
    const old = await app.inject({
      method: "POST",
      url: "/recruiter/invites/accept",
      headers: await as(BO),
      payload: { token: first.json().token },
    })
    expect(old.statusCode).toBe(404)

    const ok = await app.inject({
      method: "POST",
      url: "/recruiter/company/invites",
      headers: await as(ADA),
      payload: { email: "bo@acme.example" },
    })
    await app.inject({
      method: "POST",
      url: "/recruiter/invites/accept",
      headers: await as(BO),
      payload: { token: ok.json().token },
    })
    const byMember = await app.inject({
      method: "POST",
      url: "/recruiter/company/invites",
      headers: await as(BO),
      payload: { email: "eve@acme.example" },
    })
    expect(byMember.statusCode).toBe(403)
  })
})

describe("colleagues", () => {
  async function team() {
    const ctx = await setup()
    await ctx.app.inject({
      method: "POST",
      url: "/recruiter/company",
      headers: await ctx.as(ADA),
      payload: ACME,
    })
    const res = await ctx.app.inject({
      method: "POST",
      url: "/recruiter/company/invites",
      headers: await ctx.as(ADA),
      payload: { email: "bo@acme.example" },
    })
    await ctx.app.inject({
      method: "POST",
      url: "/recruiter/invites/accept",
      headers: await ctx.as(BO),
      payload: { token: res.json().token },
    })
    return ctx
  }

  it("never leaves a company without an admin", async () => {
    const { app, as } = await team()
    const demote = await app.inject({
      method: "PATCH",
      url: `/recruiter/company/members/${ADA}`,
      headers: await as(ADA),
      payload: { role: "member" },
    })
    expect(demote.statusCode).toBe(409)
    const promote = await app.inject({
      method: "PATCH",
      url: `/recruiter/company/members/${BO}`,
      headers: await as(ADA),
      payload: { role: "admin" },
    })
    expect(promote.statusCode).toBe(200)
  })

  it("lets admins remove colleagues and anyone leave", async () => {
    const { app, db, as } = await team()
    const byMember = await app.inject({
      method: "DELETE",
      url: `/recruiter/company/members/${ADA}`,
      headers: await as(BO),
    })
    expect(byMember.statusCode).toBe(403)
    const leave = await app.inject({
      method: "DELETE",
      url: `/recruiter/company/members/${ADA}`,
      headers: await as(ADA),
    })
    expect(leave.statusCode).toBe(200)
    expect(db.members.get(BO)?.company_role).toBe("admin")
  })
})

describe("logo", () => {
  it("uploads straight to Storage, then uses the file", async () => {
    const { app, as } = await setup()
    await app.inject({
      method: "POST",
      url: "/recruiter/company",
      headers: await as(ADA),
      payload: ACME,
    })
    const start = await app.inject({
      method: "POST",
      url: "/recruiter/company/logo",
      headers: await as(ADA),
      payload: { contentType: "image/png" },
    })
    const { path, token } = start.json()
    expect(token).toBe("upload-token")
    const notMine = await app.inject({
      method: "PUT",
      url: "/recruiter/company/logo",
      headers: await as(ADA),
      payload: { path: "someone/else.png" },
    })
    expect(notMine.statusCode).toBe(422)
    const use = await app.inject({
      method: "PUT",
      url: "/recruiter/company/logo",
      headers: await as(ADA),
      payload: { path },
    })
    expect(use.json().company.logoUrl).toContain(path)
  })
})

describe("admin approval queue", () => {
  it("lists pending companies with the creator and approves them as affiliated", async () => {
    const { app, as } = await setup()
    await app.inject({
      method: "POST",
      url: "/recruiter/company",
      headers: await as(ADA),
      payload: ACME,
    })
    const notAdmin = await app.inject({ url: "/admin/recruiters", headers: await as(ADA) })
    expect(notAdmin.statusCode).toBe(403)

    const queue = await app.inject({ url: "/admin/recruiters", headers: await auth.bearer(STAFF) })
    expect(queue.json().counts).toEqual({ pending: 1, approved: 0, rejected: 0 })
    const [company] = queue.json().companies
    expect(company).toMatchObject({
      name: "Acme",
      members: 1,
      createdBy: { name: "Ada Lovelace", email: "ada@acme.example", provider: "google" },
    })

    const approve = await app.inject({
      method: "POST",
      url: `/admin/recruiters/${company.id}/review`,
      headers: await auth.bearer(STAFF),
      payload: { decision: "approve" },
    })
    expect(approve.json().company).toMatchObject({ status: "approved", isAffiliated: true })
  })

  it("rejects with a note the recruiter sees", async () => {
    const { app, as } = await setup()
    const created = await app.inject({
      method: "POST",
      url: "/recruiter/company",
      headers: await as(ADA),
      payload: ACME,
    })
    await app.inject({
      method: "POST",
      url: `/admin/recruiters/${created.json().company.id}/review`,
      headers: await auth.bearer(STAFF),
      payload: { decision: "reject", note: "We couldn't confirm the company." },
    })
    const me = await app.inject({ url: "/recruiter/me", headers: await as(ADA) })
    expect(me.json().company).toMatchObject({
      status: "rejected",
      isAffiliated: false,
      reviewNote: "We couldn't confirm the company.",
    })
    const edited = await app.inject({
      method: "PATCH",
      url: "/recruiter/company",
      headers: await as(ADA),
      payload: { ...ACME, about: "Founded in 1999." },
    })
    expect(edited.json().company).toMatchObject({ status: "pending", reviewNote: null })
  })
})

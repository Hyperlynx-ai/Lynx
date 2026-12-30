import { beforeAll, describe, expect, it, vi } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import { memoryEmails } from "../../testing/emails.js"
import { CANDIDATE, fakeAdmin, RECRUITER, testAuth } from "../../testing/helpers.js"
import { memoryRecruiters } from "../../testing/recruiters.js"
import type { AppRole } from "../auth/require-role.js"
import { signEmailLink } from "./links.js"
import { createResendSender, type Message, type SendResult } from "./resend.js"

const STAFF = "99999999-9999-4999-8999-999999999999"
const ROLES: Record<string, AppRole> = {
  [CANDIDATE]: "candidate",
  [RECRUITER]: "recruiter",
  [STAFF]: "admin",
}
const LINK_SECRET = "l".repeat(32)
const CRON_SECRET = "a-test-cron-secret-of-some-length"

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

async function setup({ configured = true, limit = 90 } = {}) {
  const emails = memoryEmails(ROLES)
  const recruiters = memoryRecruiters({
    [RECRUITER]: { full_name: "Rita Recruiter", email: "rita@acme.ai" },
    [STAFF]: { full_name: "Sam Staff", email: "sam@hyperlynx.ai" },
  })
  const send = vi.fn(async (_message: Message): Promise<SendResult> => ({ ok: true, id: "r1" }))
  const app = await buildApp(
    readEnv({
      NODE_ENV: "test",
      AI_SERVICE_URL: "http://ai.test",
      EMAIL_ONLY_TO: "*",
      WEB_URL: "https://web.hyperlynx.ai",
      EMAIL_LINK_SECRET: LINK_SECRET,
      EMAIL_DAILY_LIMIT: String(limit),
      CRON_SECRET,
      ...(configured ? { RESEND_API_KEY: "re_test" } : {}),
    }),
    {
      verifyToken: auth.verifyToken,
      supabaseAdmin: fakeAdmin(ROLES),
      recruiterStore: recruiters.store,
      emailStore: emails.store,
      sendEmail: send,
    }
  )
  const post = (url: string, payload: object, headers: Record<string, string> = {}) =>
    app.inject({ method: "POST", url, payload, headers })
  return { app, emails, send, post }
}

describe("email choices", () => {
  it("are on for events, belong to the role, and change one at a time", async () => {
    const { app } = await setup()
    const headers = await auth.bearer(CANDIDATE)
    const url = "/me/email-preferences"
    expect((await app.inject({ url, headers })).json().choices).toEqual([
      { category: "application_updates", enabled: true },
      { category: "job_invites", enabled: true },
    ])
    const put = (payload: object) => app.inject({ method: "PUT", url, headers, payload })
    expect((await put({ category: "job_invites", enabled: false })).json().choices).toContainEqual({
      category: "job_invites",
      enabled: false,
    })
    expect((await put({ category: "applicant_digest", enabled: false })).statusCode).toBe(422)
    expect((await app.inject({ url })).statusCode).toBe(401)
  })

  it("work from an email's link without signing in, for that person only", async () => {
    const { app, post } = await setup()
    const token = signEmailLink(LINK_SECRET, CANDIDATE, "job_invites")
    expect((await post("/email-preferences/open", { token })).json()).toMatchObject({
      category: "job_invites",
      choices: [{ enabled: true }, { enabled: true }],
    })
    // One-click: only the token.
    expect((await post("/email-preferences/set", { token })).statusCode).toBe(200)
    const mine = await app.inject({
      url: "/me/email-preferences",
      headers: await auth.bearer(CANDIDATE),
    })
    expect(mine.json().choices[1]).toEqual({ category: "job_invites", enabled: false })

    const forged = token.replace(CANDIDATE, RECRUITER)
    expect((await post("/email-preferences/set", { token: forged })).statusCode).toBe(404)
  })
})

describe("the hourly job", () => {
  it("needs the secret, and sends nothing until Resend is set up", async () => {
    const off = await setup({ configured: false })
    const headers = { authorization: `Bearer ${CRON_SECRET}` }
    expect((await off.post("/cron/emails", {})).statusCode).toBe(401)
    expect((await off.post("/cron/emails", {}, headers)).json()).toMatchObject({
      configured: false,
      sent: 0,
    })
    const on = await setup()
    expect((await on.post("/cron/emails", {}, headers)).json()).toMatchObject({
      configured: true,
      sent: 0,
    })
    // Vercel's cron can only GET.
    expect((await on.app.inject({ url: "/cron/emails" })).statusCode).toBe(401)
    expect((await on.app.inject({ url: "/cron/emails", headers })).json()).toMatchObject({
      configured: true,
    })
  })
})

describe("the admin's page", () => {
  it("keeps the team's note for the next newsletter, and shows it in the preview", async () => {
    const { app, emails } = await setup()
    const headers = await auth.bearer(STAFF)
    const page = async () => (await app.inject({ url: "/admin/emails", headers })).json().newsletter
    const { issue, note } = await page()
    expect(note).toBeNull()
    const put = (payload: object, as = headers) =>
      app.inject({ method: "PUT", url: "/admin/emails/newsletter-note", headers: as, payload })
    expect((await put({ issue, note: "  Come to the job fair.  " })).json()).toEqual({
      issue,
      note: "Come to the job fair.",
    })
    expect(await page()).toEqual({ issue, note: "Come to the job fair." })
    const preview = await app.inject({ url: "/admin/emails/preview/newsletter", headers })
    expect(preview.json().text).toContain("Come to the job fair.")

    expect((await put({ issue: "2026-01-06", note: "Late" })).statusCode).toBe(409)
    expect((await put({ issue, note: "x".repeat(1001) })).statusCode).toBe(400)
    expect((await put({ issue, note: "x" }, await auth.bearer(CANDIDATE))).statusCode).toBe(403)
    await put({ issue, note: " " })
    expect(emails.notes.size).toBe(0)
  })

  it("shows the setup, a preview, and sends a test to the admin only", async () => {
    const { app, post, send, emails } = await setup()
    const headers = await auth.bearer(STAFF, { email: "sam@hyperlynx.ai" })
    expect((await app.inject({ url: "/admin/emails", headers })).json()).toMatchObject({
      sending: { usedToday: 0, dailyLimit: 90, onlyTo: null, postalAddress: false },
      log: [],
    })
    const preview = await app.inject({ url: "/admin/emails/preview/job_invite", headers })
    expect(preview.json().html).toContain("https://web.hyperlynx.ai")

    const sent = await post("/admin/emails/test", { kind: "job_invite" }, headers)
    expect(sent.json()).toEqual({ ok: true, to: "sam@hyperlynx.ai" })
    expect(send.mock.calls[0]![0].to).toBe("sam@hyperlynx.ai")
    expect([...emails.log.values()]).toMatchObject([{ kind: "test", status: "sent" }])

    const notStaff = await auth.bearer(CANDIDATE, { email: "nia@hyperlynx.ai" })
    expect((await post("/admin/emails/test", { kind: "test" }, notStaff)).statusCode).toBe(403)
  })

  it("says when today's limit is used up", async () => {
    const { post, send } = await setup({ limit: 0 })
    const headers = await auth.bearer(STAFF, { email: "sam@hyperlynx.ai" })
    const res = await post("/admin/emails/test", { kind: "test" }, headers)
    expect(res.json()).toEqual({ error: "daily_limit" })
    expect(send).not.toHaveBeenCalled()
  })
})

it("emails approval right away, and colleagues' invites from then on", async () => {
  const { post, emails, send } = await setup()
  const headers = await auth.bearer(RECRUITER, { email: "rita@acme.ai" })
  const acme = { name: "Acme", website: "acme.ai", country: "AE", about: null }
  const company = (await post("/recruiter/company", acme, headers)).json().company
  const invite = (email: string) => post("/recruiter/company/invites", { email }, headers)
  expect((await invite("bo@acme.ai")).json()).toMatchObject({ emailed: false })
  expect(send).not.toHaveBeenCalled()

  // The database queues this one when the review creates the notification.
  emails.queue.push({
    id: "approved",
    kind: "company_approved",
    data: { title: "Acme is approved", href: "/recruiter/company" },
    attempts: 1,
    user_id: RECRUITER,
    email: "rita@acme.ai",
    confirmed: true,
    full_name: "Rita Recruiter",
    turned_off: [],
  })
  const review = await post(
    `/admin/recruiters/${company.id}/review`,
    { decision: "approve", note: null },
    await auth.bearer(STAFF)
  )
  expect(review.statusCode).toBe(200)
  await vi.waitFor(() => expect(emails.log.get("approved")?.status).toBe("sent"))

  const res = await invite("cy@acme.ai")
  expect(res.json()).toMatchObject({ emailed: true })
  expect(send.mock.lastCall![0].to).toBe("cy@acme.ai")
  expect(send.mock.lastCall![0].html).toContain(`/recruiter/join?token=${res.json().token}`)
})

describe("Resend's answers", () => {
  const answer = (status: number, body: object) =>
    createResendSender("re_test", async () => Response.json(body, { status }))({
      from: "a",
      to: "b",
      subject: "c",
      html: "d",
      text: "e",
      idempotencyKey: "f",
    })
  it.each([
    [200, { id: "r1" }, { ok: true, id: "r1" }],
    [429, { name: "daily_quota_exceeded" }, { retry: "tomorrow" }],
    [429, { name: "rate_limit_exceeded" }, { retry: "soon" }],
    [503, {}, { retry: "soon", reason: "http_503" }],
    [403, { name: "validation_error" }, { retry: "soon" }],
    [422, { name: "invalid_to_address" }, { retry: "never", reason: "invalid_to_address" }],
    [409, { name: "invalid_idempotent_request" }, { ok: true }],
  ])("%i %o", async (status, body, expected) => {
    expect(await answer(status, body)).toMatchObject(expected)
  })
})

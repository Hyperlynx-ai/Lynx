import { describe, expect, it, vi } from "vitest"

import { readEnv } from "../../env.js"
import { emailSender } from "../../shared/emails.js"
import { memoryEmails } from "../../testing/emails.js"
import { readEmailLink, signEmailLink } from "./links.js"
import type { Message, SendResult } from "./resend.js"
import {
  blockedAddress,
  createEmailer,
  emailConfig,
  type EmailConfig,
  indiaDay,
  nextIssue,
} from "./service.js"
import type { ClaimedEmail } from "./store.js"

const SECRET = "s".repeat(32)
const USER = "11111111-1111-1111-1111-111111111111"
const log = { info: () => undefined, error: () => undefined }

const queued = (over: Partial<ClaimedEmail> = {}): ClaimedEmail => ({
  id: "e1",
  kind: "job_invite",
  data: { title: "Acme invites you to apply for Analyst", href: "/app/opportunities/1" },
  attempts: 1,
  user_id: USER,
  email: "owner@hyperlynx.ai",
  confirmed: true,
  full_name: "Nia Candidate",
  turned_off: [],
  ...over,
})

function setup(config: Partial<EmailConfig> = {}, result: SendResult = { ok: true, id: "r1" }) {
  const emails = memoryEmails()
  const send = vi.fn(async (_message: Message) => result)
  const emailer = createEmailer({
    store: emails.store,
    send,
    config: {
      from: { support: "support@hyperlynx.ai", updates: "updates@hyperlynx.ai" },
      webUrl: "https://web.hyperlynx.ai",
      linkSecret: SECRET,
      postalAddress: null,
      dailyLimit: 90,
      onlyTo: null,
      ...config,
    },
  })
  return { ...emails, send, emailer }
}

describe("sending emails", () => {
  it("sends a queued email with a working turn-off link", async () => {
    const { queue, send, emailer, log: sent } = setup()
    queue.push(queued())
    expect(await emailer.deliver(log)).toEqual({ sent: 1, skipped: 0, failed: 0, waiting: 0 })
    const message = send.mock.calls[0]![0]
    expect(message).toMatchObject({
      from: "support@hyperlynx.ai",
      to: "owner@hyperlynx.ai",
      idempotencyKey: "e1",
    })
    expect(message.headers!["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click")
    const token = new URL(message.headers!["List-Unsubscribe"]!.slice(1, -1)).searchParams.get(
      "token"
    )!
    expect(readEmailLink(SECRET, token)).toEqual({ userId: USER, category: "job_invites" })
    expect(sent.get("e1")).toMatchObject({ status: "sent", provider_id: "r1" })
  })

  it.each([
    ["turned_off", { turned_off: ["job_invites"] }, {}],
    ["unconfirmed", { confirmed: false }, {}],
    ["no_account", { email: null }, {}],
    ["test_address", { email: "e2e-nia@example.test" }, {}],
    ["not_allowed", { email: "someone@company.ai" }, { onlyTo: ["owner@hyperlynx.ai"] }],
  ])("never sends: %s", async (reason, row, config) => {
    const { queue, send, emailer, log: sent } = setup(config)
    queue.push(queued(row))
    expect((await emailer.deliver(log)).skipped).toBe(1)
    expect(send).not.toHaveBeenCalled()
    expect(sent.get("e1")).toMatchObject({ status: "skipped", reason })
  })

  it("keeps the rest for tomorrow when Resend's day is full", async () => {
    const {
      queue,
      send,
      emailer,
      log: sent,
    } = setup(
      {},
      {
        ok: false,
        retry: "tomorrow",
        reason: "daily_quota_exceeded",
      }
    )
    queue.push(queued(), queued({ id: "e2" }))
    expect((await emailer.deliver(log)).waiting).toBe(2)
    expect(send).toHaveBeenCalledTimes(1)
    expect(sent.get("e2")).toMatchObject({ status: "queued", reason: "daily_limit" })
  })

  it("sends job alerts from updates@, with every job's link", async () => {
    const { queue, send, emailer } = setup({ postalAddress: "1 Sample Street" })
    const jobs = [
      { id: "j1", title: "Staff Nurse", company: "Gulf Care", country: "AE", reason: "Fits you." },
      { id: "j2", title: "Ward Nurse", remote: true },
    ]
    queue.push(queued({ kind: "job_alert", data: { jobs } }))
    await emailer.deliver(log)
    const message = send.mock.calls[0]![0]
    expect(message.from).toBe("updates@hyperlynx.ai")
    expect(message.subject).toBe("Staff Nurse and 1 more new job for you")
    expect(message.html).toContain("https://web.hyperlynx.ai/app/opportunities/j2")
    expect(message.text).toContain("Gulf Care · United Arab Emirates")
    expect(message.text).toContain("1 Sample Street")
    expect(message.headers!["List-Unsubscribe"]).toContain("job_alerts")
  })

  it.each([
    ["in the morning", "2026-12-13T04:10:00Z", "1 Sample Street", ["2026-12-13"]],
    ["not at night", "2026-12-13T16:00:00Z", "1 Sample Street", []],
    ["not without a postal address", "2026-12-13T04:10:00Z", null, []],
  ])("queues job alerts %s", async (_when, time, postalAddress, days) => {
    const { store, alertDays, digestDays } = memoryEmails()
    const emailer = createEmailer({
      store,
      send: vi.fn(),
      config: { ...setup().emailer.config, postalAddress },
      now: () => Date.parse(time),
    })
    await emailer.hourly(log)
    expect(alertDays).toEqual(days)
    expect(digestDays).toEqual(["2026-12-13"])
  })

  it("sends the newsletter with the team's note for that Tuesday", async () => {
    const { queue, notes, send, emailer } = setup({ postalAddress: "1 Sample Street" })
    const data = {
      issue: "2026-12-29",
      intro: "Two new roles ask for your ward experience.",
      jobs: [],
      tip: { about: "interview", title: "Finish with the result", text: "Say what changed." },
    }
    notes.set("2026-12-29", "We are at the Kochi job fair.\n\nCome and say hello.")
    notes.set("2027-01-05", "Next week's note.")
    queue.push(queued({ kind: "newsletter", data }))
    await emailer.deliver(log)
    const message = send.mock.calls[0]![0]
    expect(message.from).toBe("updates@hyperlynx.ai")
    expect(message.text).toContain("Come and say hello.")
    expect(message.text).not.toContain("Next week's note.")
    expect(message.html).toContain("https://web.hyperlynx.ai/app/interviews")
    expect(message.headers!["List-Unsubscribe"]).toContain("newsletter")
  })

  it("sends no newsletter or job alert without a postal address", async () => {
    const { queue, send, emailer, log: sent } = setup()
    queue.push(queued({ kind: "newsletter", data: {} }), queued({ id: "e2", kind: "job_alert" }))
    expect((await emailer.deliver(log)).skipped).toBe(2)
    expect(sent.get("e1")).toMatchObject({ status: "skipped", reason: "no_postal_address" })
    expect(send).not.toHaveBeenCalled()
  })

  it.each([
    ["on a Sunday", "2026-12-27T12:00:00Z", "2026-12-29"],
    ["on Monday night in India", "2026-12-28T18:00:00Z", "2026-12-29"],
    ["on Tuesday before 09:00 in India", "2026-12-29T03:00:00Z", "2026-12-29"],
    ["on Tuesday once it goes out", "2026-12-29T03:30:00Z", "2027-01-05"],
    ["on a Wednesday", "2026-12-30T12:00:00Z", "2027-01-05"],
  ])("knows the next newsletter's Tuesday %s", (_when, time, issue) => {
    expect(nextIssue(new Date(time))).toBe(issue)
  })

  it("emails invites only for approved companies", async () => {
    const { send, emailer } = setup()
    const invite = (status: string) =>
      emailer.sendInvite(
        {
          id: status,
          email: "colleague@hyperlynx.ai",
          token: "t",
          company: { id: "c1", name: "Acme", status },
          inviterName: "Rita",
        },
        log
      )
    expect(await invite("pending")).toBe(false)
    expect(send).not.toHaveBeenCalled()
    expect(await invite("approved")).toBe(true)
  })
})

it("keeps what people sign up for apart from what they need", () => {
  expect(emailSender("newsletter")).toBe("updates")
  expect(emailSender("job_alerts")).toBe("updates")
  expect(emailSender("application_updates")).toBe("support")
  expect(emailSender(null)).toBe("support")
})

it("refuses links we didn't sign", () => {
  const token = signEmailLink(SECRET, USER, "job_alerts")
  expect(readEmailLink(SECRET, token)).toEqual({ userId: USER, category: "job_alerts" })
  expect(readEmailLink(SECRET, token.replace("job_alerts", "newsletter"))).toBeNull()
  expect(readEmailLink("x".repeat(32), token)).toBeNull()
  expect(readEmailLink(SECRET, "nonsense")).toBeNull()
})

it("sends to nobody until addresses are listed, in production too", () => {
  const onlyTo = (value?: string) =>
    emailConfig(
      readEnv({
        NODE_ENV: "test",
        VERCEL_ENV: "production",
        RESEND_API_KEY: "re_test",
        EMAIL_LINK_SECRET: SECRET,
        ...(value === undefined ? {} : { EMAIL_ONLY_TO: value }),
      })
    )!.onlyTo
  expect(onlyTo()).toEqual([])
  expect(onlyTo("Owner@hyperlynx.ai, b@hyperlynx.ai")).toEqual([
    "owner@hyperlynx.ai",
    "b@hyperlynx.ai",
  ])
  expect(onlyTo("*")).toBeNull()
})

it("knows reserved test domains and the morning in India", () => {
  expect(blockedAddress("a@sub.example.com", null)).toBe("test_address")
  expect(blockedAddress("a@contest.com", null)).toBeNull()
  expect(indiaDay(new Date("2026-12-13T03:29:00Z"))).toEqual({
    day: "2026-12-13",
    due: false,
    morning: false,
  })
  expect(indiaDay(new Date("2026-12-13T03:30:00Z"))).toEqual({
    day: "2026-12-13",
    due: true,
    morning: true,
  })
  expect(indiaDay(new Date("2026-12-13T07:30:00Z"))).toMatchObject({ due: true, morning: false })
})

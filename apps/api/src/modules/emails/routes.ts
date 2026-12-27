import type { FastifyRequest, preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { randomUUID } from "node:crypto"
import { z } from "zod"

import { cronAllowed } from "../../lib/cron.js"
import {
  EMAIL_TEXT_VERSION,
  EmailCategory,
  EmailChoice,
  EmailKind,
  EmailStatus,
  NEWSLETTER_NOTE_MAX,
} from "../../shared/emails.js"
import { readEmailLink } from "./links.js"
import { emailChoices, type Emailer, nextIssue, render } from "./service.js"
import type { EmailRow, EmailStore } from "./store.js"

const ErrorResponse = z.object({ error: z.string() })
const Token = z.object({ token: z.string().min(1).max(300) })
const Choices = z.object({ choices: z.array(EmailChoice) })

const LogEntry = z.object({
  id: z.string(),
  kind: EmailKind,
  status: EmailStatus,
  reason: z.string().nullable(),
  attempts: z.number(),
  createdAt: z.string(),
  sentAt: z.string().nullable(),
})

export const toLogEntry = (row: EmailRow): z.infer<typeof LogEntry> => ({
  id: row.id,
  kind: row.kind,
  status: row.status,
  reason: row.reason,
  attempts: row.attempts,
  createdAt: row.created_at,
  sentAt: row.sent_at,
})

type EmailRoutesOptions = {
  requireUser: preHandlerHookHandler
  requireAdmin: preHandlerHookHandler
  emailStore: EmailStore | undefined
  /** Null until Resend is set up: choices and previews work, nothing is sent. */
  emailer: Emailer | null
  linkSecret: string | undefined
  cronSecret: string | undefined
  /** This environment's website, for the previews' links. */
  webUrl: string
}

/** Email choices, links under emails, the hourly job and the admin's page (chunk 8.1). */
export const emailRoutes: FastifyPluginAsyncZod<EmailRoutesOptions> = async (
  app,
  { requireUser, requireAdmin, emailStore: store, emailer, linkSecret, cronSecret, webUrl }
) => {
  const unavailable = { error: "database_not_configured" }

  /** The person's switches, or null when the account is gone. */
  async function choicesOf(s: EmailStore, userId: string) {
    const settings = await s.settings(userId)
    return settings ? emailChoices(settings) : null
  }

  /** Turns one kind of email on or off, if the person has that switch. */
  async function choose(s: EmailStore, userId: string, category: EmailCategory, enabled: boolean) {
    const choices = await choicesOf(s, userId)
    if (!choices?.some((c) => c.category === category)) return null
    await s.setPreference(userId, category, enabled, EMAIL_TEXT_VERSION)
    return choices.map((c) => (c.category === category ? { category, enabled } : c))
  }

  app.get(
    "/me/email-preferences",
    {
      preHandler: requireUser,
      schema: {
        summary: "Which emails the signed-in person gets",
        tags: ["account"],
        security: [{ bearer: [] }],
        response: { 200: Choices, 503: ErrorResponse },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      return { choices: (await choicesOf(store, request.user!.id)) ?? [] }
    }
  )

  app.put(
    "/me/email-preferences",
    {
      preHandler: requireUser,
      schema: {
        summary: "Turn one kind of email on or off; logs the change (policy PRIV-03)",
        tags: ["account"],
        security: [{ bearer: [] }],
        body: EmailChoice,
        response: { 200: Choices, 422: ErrorResponse, 503: ErrorResponse },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const { category, enabled } = request.body
      const choices = await choose(store, request.user!.id, category, enabled)
      if (!choices) return reply.code(422).send({ error: "not_your_email" })
      return { choices }
    }
  )

  // The links under an email: no sign-in, the signed token says who.

  /** Who a link is about, with their switches; null when we didn't make it or they're gone. */
  async function fromLink(token: string) {
    const link = linkSecret ? readEmailLink(linkSecret, token) : null
    if (!link || !store) return null
    const choices = await choicesOf(store, link.userId)
    return choices ? { ...link, store, choices } : null
  }

  app.post(
    "/email-preferences/open",
    {
      schema: {
        summary: "What an email's turn-off link is about (the token travels in the body)",
        tags: ["emails"],
        body: Token,
        response: {
          200: Choices.extend({ category: EmailCategory }),
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store || !linkSecret) return reply.code(503).send({ error: "emails_not_configured" })
      const link = await fromLink(request.body.token)
      if (!link) return reply.code(404).send({ error: "link_invalid" })
      return { category: link.category, choices: link.choices }
    }
  )

  app.post(
    "/email-preferences/set",
    {
      schema: {
        summary: "Turn a kind of email on or off from an email's link (default: turn its kind off)",
        tags: ["emails"],
        body: Token.extend({
          category: EmailCategory.optional(),
          enabled: z.boolean().default(false),
        }),
        response: { 200: Choices, 404: ErrorResponse, 422: ErrorResponse, 503: ErrorResponse },
      },
    },
    async (request, reply) => {
      if (!store || !linkSecret) return reply.code(503).send({ error: "emails_not_configured" })
      const link = await fromLink(request.body.token)
      if (!link) return reply.code(404).send({ error: "link_invalid" })
      const { category = link.category, enabled } = request.body
      const choices = await choose(store, link.userId, category, enabled)
      if (!choices) return reply.code(422).send({ error: "not_your_email" })
      return { choices }
    }
  )

  // Vercel's cron can only GET, and is the one that comes on time (KL-91).
  app.route({
    method: ["GET", "POST"],
    url: "/cron/emails",
    schema: {
      tags: ["jobs"],
      summary:
        "Every morning (Vercel Cron) and through the day (GitHub Actions): queues the day's summaries and job alerts, sends what is queued, deletes old log entries",
      response: {
        200: z.object({
          /** False until Resend is set up: nothing was sent. */
          configured: z.boolean(),
          queued: z.number(),
          sent: z.number(),
          skipped: z.number(),
          failed: z.number(),
          waiting: z.number(),
        }),
        401: ErrorResponse,
        503: ErrorResponse,
      },
    },
    handler: async (request, reply) => {
      if (!cronSecret || !store) return reply.code(503).send({ error: "cron_not_configured" })
      if (!cronAllowed(request, cronSecret)) {
        return reply.code(401).send({ error: "unauthorized" })
      }
      if (!emailer) {
        return { configured: false, queued: 0, sent: 0, skipped: 0, failed: 0, waiting: 0 }
      }
      return { configured: true, ...(await emailer.hourly(request.log)) }
    },
  })

  const admin = [requireUser, requireAdmin]
  const doc = { tags: ["admin"], security: [{ bearer: [] }] }

  app.get(
    "/admin/emails",
    {
      preHandler: admin,
      schema: {
        ...doc,
        summary: "Whether emails are set up, today's use and the latest entries of the send log",
        response: {
          200: z.object({
            /** Null until Resend is set up. */
            sending: z
              .object({
                /** Account and event emails; job alerts and the newsletter. */
                from: z.object({ support: z.string(), updates: z.string() }),
                dailyLimit: z.number(),
                usedToday: z.number(),
                /** How many addresses may get emails; null: everyone with a confirmed one. */
                onlyTo: z.number().nullable(),
                postalAddress: z.boolean(),
              })
              .nullable(),
            templates: z.array(EmailKind),
            /** The next newsletter: its Tuesday, and the team's note in it. */
            newsletter: z.object({ issue: z.string(), note: z.string().nullable() }),
            log: z.array(LogEntry),
          }),
          403: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (_request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const issue = nextIssue(new Date())
      const [usedToday, rows, note] = await Promise.all([
        store.usedToday(),
        store.recent(100),
        store.newsletterNote(issue),
      ])
      return {
        sending: emailer
          ? {
              from: emailer.config.from,
              dailyLimit: emailer.config.dailyLimit,
              usedToday,
              onlyTo: emailer.config.onlyTo?.length ?? null,
              postalAddress: emailer.config.postalAddress !== null,
            }
          : null,
        templates: EmailKind.options,
        newsletter: { issue, note },
        log: rows.map(toLogEntry),
      }
    }
  )

  app.put(
    "/admin/emails/newsletter-note",
    {
      preHandler: admin,
      schema: {
        ...doc,
        summary: "The team's note in the next newsletter; empty removes it",
        body: z.object({
          /** The Tuesday the page showed: by the time they save, it may have gone out. */
          issue: z.iso.date(),
          note: z.string().trim().max(NEWSLETTER_NOTE_MAX),
        }),
        response: {
          200: z.object({ issue: z.string(), note: z.string().nullable() }),
          403: ErrorResponse,
          409: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const { issue, note } = request.body
      if (issue !== nextIssue(new Date())) return reply.code(409).send({ error: "issue_sent" })
      await store.setNewsletterNote(issue, note || null, request.user!.id)
      return { issue, note: note || null }
    }
  )

  /** Made-up data for one email; the newsletter with the note written for the next issue. */
  const sampleOf = async (kind: EmailKind): Promise<Record<string, unknown>> => {
    const { SAMPLES } = await import("@lynx/emails")
    if (kind !== "newsletter") return SAMPLES[kind] as Record<string, unknown>
    const issue = nextIssue(new Date())
    return { ...SAMPLES.newsletter, issue, note: (await store?.newsletterNote(issue)) ?? null }
  }

  app.get(
    "/admin/emails/preview/:kind",
    {
      preHandler: admin,
      schema: {
        ...doc,
        summary: "One email with made-up data, as people get it",
        params: z.object({ kind: EmailKind }),
        response: {
          200: z.object({ subject: z.string(), html: z.string(), text: z.string() }),
          403: ErrorResponse,
        },
      },
    },
    async (request) => {
      const { kind } = request.params
      return render(kind, await sampleOf(kind), {
        webUrl,
        firstName: "Nia",
        turnOffUrl: `${webUrl}/unsubscribe`,
        postalAddress: emailer?.config.postalAddress ?? null,
      })
    }
  )

  app.post(
    "/admin/emails/test",
    {
      preHandler: admin,
      schema: {
        ...doc,
        summary: "Send one email with made-up data to the signed-in admin's own address",
        body: z.object({ kind: EmailKind }),
        response: {
          200: z.object({ ok: z.literal(true), to: z.string() }),
          403: ErrorResponse,
          409: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request: FastifyRequest<{ Body: { kind: EmailKind } }>, reply) => {
      if (!emailer) return reply.code(503).send({ error: "emails_not_configured" })
      const to = request.user!.email
      if (!to) return reply.code(409).send({ error: "no_address" })
      const { kind } = request.body
      const reason = await emailer.sendNow(
        {
          kind: "test",
          template: kind,
          to,
          userId: request.user!.id,
          dedupeKey: `test:${randomUUID()}`,
          data: await sampleOf(kind),
        },
        request.log
      )
      if (reason) return reply.code(409).send({ error: reason })
      return { ok: true as const, to }
    }
  )
}

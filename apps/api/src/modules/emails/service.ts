import {
  EMAIL_CATEGORIES,
  EMAIL_KINDS,
  type EmailCategory,
  type EmailChoice,
  type EmailKind,
  emailSender,
  type EmailSender,
} from "../../shared/emails.js"
import type { Env } from "../../env.js"
import { signEmailLink } from "./links.js"
import type { SendEmail, SendResult } from "./resend.js"
import type { ClaimedEmail, EmailSettingsRow, EmailStore } from "./store.js"

/** Tries before an email is given up. */
export const MAX_ATTEMPTS = 5
/** Invite emails a company can send a day (ADR 0016). */
export const INVITES_PER_DAY = 20
/** How long the log is kept (policy PRIV-06). */
export const LOG_KEEP_DAYS = 180

const DAY_MS = 86_400_000

export type EmailConfig = {
  from: Record<EmailSender, string>
  webUrl: string
  linkSecret: string
  postalAddress: string | null
  dailyLimit: number
  /** The only addresses that get anything. Null (EMAIL_ONLY_TO=*): anyone confirmed. */
  onlyTo: string[] | null
}

/** This environment's website, for the links in emails. */
export function webUrl(env: Env): string {
  const url =
    env.WEB_URL ??
    (env.VERCEL_ENV === "production"
      ? "https://lynx-web-pi.vercel.app"
      : env.VERCEL_ENV === "preview"
        ? "https://lynx-web-git-main-sujaan-bhattacharyyas-projects.vercel.app"
        : "http://localhost:3000")
  return url.replace(/\/+$/, "")
}

/** The settings for sending, or null while something is missing: nothing is sent then. */
export function emailConfig(env: Env): EmailConfig | null {
  if (!env.RESEND_API_KEY || !env.EMAIL_LINK_SECRET) return null
  const listed = (env.EMAIL_ONLY_TO ?? "")
    .split(",")
    .map((address) => address.trim().toLowerCase())
    .filter(Boolean)
  return {
    from: { support: env.EMAIL_FROM_SUPPORT, updates: env.EMAIL_FROM_UPDATES },
    webUrl: webUrl(env),
    linkSecret: env.EMAIL_LINK_SECRET,
    postalAddress: env.EMAIL_POSTAL_ADDRESS ?? null,
    dailyLimit: env.EMAIL_DAILY_LIMIT,
    // Nobody by default. While sign-ups aren't confirmed, Supabase marks every
    // address as confirmed, so a typed-in stranger's address would get emails
    // (KL-29); staging and local accounts are made up anyway.
    onlyTo: listed.includes("*") ? null : listed,
  }
}

/** Domains reserved for tests and examples (RFC 2606): every synthetic account has one. */
const TEST_ADDRESS = /[@.](?:test|example|invalid|localhost)$|[@.]example\.(?:com|net|org)$/i

/** Why this address gets nothing, or null. */
export function blockedAddress(address: string, onlyTo: string[] | null): string | null {
  if (TEST_ADDRESS.test(address)) return "test_address"
  if (onlyTo && !onlyTo.includes(address.toLowerCase())) return "not_allowed"
  return null
}

/** The switches a person has, by role: event emails are on unless turned off. */
export function emailChoices(settings: EmailSettingsRow): EmailChoice[] {
  return (Object.keys(EMAIL_CATEGORIES) as EmailCategory[]).flatMap((category): EmailChoice[] => {
    if (EMAIL_CATEGORIES[category].role !== settings.role) return []
    if (category === "job_alerts" || category === "newsletter") {
      return settings.candidate ? [{ category, enabled: settings.candidate[category] }] : []
    }
    const chosen = settings.preferences.find((p) => p.category === category)
    return [{ category, enabled: chosen?.enabled ?? true }]
  })
}

/**
 * Today in India, and what is due: the summaries from 09:00 on, and the emails
 * people read over breakfast (job alerts) only until 13:00, so a late job
 * doesn't send them at night.
 */
export function indiaDay(now: Date): { day: string; due: boolean; morning: boolean } {
  const local = new Date(now.getTime() + 5.5 * 3_600_000)
  const hour = local.getUTCHours()
  return {
    day: local.toISOString().slice(0, 10),
    due: hour >= 9,
    morning: hour >= 9 && hour < 13,
  }
}

/** The Tuesday whose newsletter is still being prepared: its emails go out from 09:00 in India. */
export function nextIssue(now: Date): string {
  const { day, due } = indiaDay(now)
  const date = new Date(`${day}T00:00:00Z`)
  // Sunday is 0, so Tuesday is 2.
  let ahead = (2 - date.getUTCDay() + 7) % 7
  if (ahead === 0 && due) ahead = 7
  return new Date(date.getTime() + ahead * DAY_MS).toISOString().slice(0, 10)
}

/** When Resend's daily count starts again, with ten minutes to spare. */
const tomorrow = (now: number) =>
  new Date((Math.floor(now / DAY_MS) + 1) * DAY_MS + 10 * 60_000).toISOString()

export type Outcome = { sent: number; skipped: number; failed: number; waiting: number }

type Log = {
  info: (details: object, message: string) => void
  error: (details: object, message: string) => void
}

type EmailerDeps = {
  store: EmailStore
  send: SendEmail
  config: EmailConfig
  now?: () => number
}

/** The templates are loaded only when something is sent: they slow the API's start. */
export async function render(
  kind: EmailKind,
  data: Record<string, unknown>,
  context: {
    webUrl: string
    firstName?: string | null
    turnOffUrl?: string | null
    postalAddress?: string | null
  }
) {
  const { renderEmail } = await import("@lynx/emails")
  // The queue's data was written for this kind by our own database functions.
  return renderEmail(kind, data as never, context)
}

export const turnOffUrl = (
  config: Pick<EmailConfig, "webUrl" | "linkSecret">,
  userId: string,
  category: EmailCategory
) =>
  `${config.webUrl}/unsubscribe?token=${encodeURIComponent(signEmailLink(config.linkSecret, userId, category))}`

/** Sends what is queued, and a few emails at once (chunk 8.1). */
export function createEmailer({ store, send, config, now = Date.now }: EmailerDeps) {
  /** Writes and sends one email; the caller notes the result. */
  async function write(
    email: {
      id: string
      kind: EmailKind
      data: Record<string, unknown>
      userId: string | null
      to: string
      fullName: string | null
    },
    log: Log
  ): Promise<SendResult> {
    const category = EMAIL_KINDS[email.kind]
    const stop = category && email.userId ? turnOffUrl(config, email.userId, category) : null
    let message
    try {
      message = await render(email.kind, email.data, {
        webUrl: config.webUrl,
        firstName: email.fullName?.trim().split(/\s+/)[0] ?? null,
        turnOffUrl: stop,
        postalAddress: config.postalAddress,
      })
    } catch (error) {
      log.error({ emailId: email.id, kind: email.kind, err: error }, "email not written")
      return { ok: false, retry: "never", reason: "render_failed" }
    }
    return send({
      from: config.from[emailSender(category)],
      to: email.to,
      ...message,
      // "Unsubscribe" in the mail app itself (RFC 8058).
      ...(stop
        ? {
            headers: {
              "List-Unsubscribe": `<${stop}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
          }
        : {}),
      idempotencyKey: email.id,
    })
  }

  /** Why a queued email isn't sent after all, or null. */
  function skipReason(row: ClaimedEmail): string | null {
    if (!row.email) return "no_account"
    if (!row.confirmed) return "unconfirmed"
    const category = EMAIL_KINDS[row.kind]
    if (category && row.turned_off.includes(category)) return "turned_off"
    if (emailSender(category) === "updates" && !config.postalAddress) return "no_postal_address"
    return blockedAddress(row.email, config.onlyTo)
  }

  return {
    config,

    /** Sends queued emails until none are left, today's limit is reached or time is up. */
    async deliver(log: Log, { max = 200, forMs = 45_000 } = {}): Promise<Outcome> {
      const outcome: Outcome = { sent: 0, skipped: 0, failed: 0, waiting: 0 }
      const until = now() + forMs
      let taken = 0
      const notes = new Map<string, string | null>()
      while (taken < max && now() < until) {
        const rows = await store.claim(Math.min(20, max - taken), config.dailyLimit)
        if (!rows.length) break
        taken += rows.length
        let fullUntil: string | null = null
        for (const row of rows) {
          if (fullUntil) {
            await store.update(row.id, {
              status: "queued",
              reason: "daily_limit",
              send_after: fullUntil,
            })
            outcome.waiting++
            continue
          }
          const skip = skipReason(row)
          if (skip) {
            await store.update(row.id, { status: "skipped", reason: skip })
            outcome.skipped++
            continue
          }
          let data = row.data
          if (row.kind === "newsletter" && typeof data.issue === "string") {
            // Read now and not when Lynx wrote the issue, so it can be edited until Tuesday.
            const issue = data.issue
            if (!notes.has(issue)) notes.set(issue, await store.newsletterNote(issue))
            data = { ...data, note: notes.get(issue) }
          }
          const result = await write(
            {
              id: row.id,
              kind: row.kind,
              data,
              userId: row.user_id,
              to: row.email!,
              fullName: row.full_name,
            },
            log
          )
          if ("id" in result) {
            await store.update(row.id, { status: "sent", provider_id: result.id })
            outcome.sent++
          } else if (result.retry === "tomorrow") {
            fullUntil = tomorrow(now())
            await store.update(row.id, {
              status: "queued",
              reason: "daily_limit",
              send_after: fullUntil,
            })
            outcome.waiting++
          } else if (result.retry === "soon" && row.attempts < MAX_ATTEMPTS) {
            await store.update(row.id, {
              status: "queued",
              reason: result.reason,
              send_after: new Date(now() + row.attempts ** 2 * 5 * 60_000).toISOString(),
            })
            outcome.waiting++
          } else {
            const reason = result.retry === "soon" ? "gave_up" : result.reason
            await store.update(row.id, { status: "failed", reason })
            log.error({ emailId: row.id, kind: row.kind, reason: result.reason }, "email failed")
            outcome.failed++
          }
        }
        if (fullUntil) break
      }
      if (taken) log.info(outcome, "emails delivered")
      return outcome
    },

    /**
     * Sends one email now, not through the queue: a colleague's invite (its
     * link exists only in this request) or an admin's test. Returns null when
     * it was sent, or why not.
     */
    async sendNow(
      input: {
        kind: "colleague_invite" | "test"
        /** Which template a test shows (default: the kind's own). */
        template?: EmailKind
        to: string
        userId: string | null
        fullName?: string | null
        dedupeKey: string
        data: Record<string, unknown>
      },
      log: Log
    ): Promise<string | null> {
      const blocked = blockedAddress(input.to, config.onlyTo)
      if (blocked) return blocked
      const id = await store.start(
        { kind: input.kind, userId: input.userId, dedupeKey: input.dedupeKey, data: {} },
        config.dailyLimit
      )
      if (!id) return "daily_limit"
      const result = await write(
        {
          id,
          kind: input.template ?? input.kind,
          data: input.data,
          userId: input.userId,
          to: input.to,
          fullName: input.fullName ?? null,
        },
        log
      )
      await store.update(
        id,
        "id" in result
          ? { status: "sent", provider_id: result.id }
          : { status: "failed", reason: result.reason }
      )
      if ("id" in result) return null
      log.error({ emailId: id, kind: input.kind, reason: result.reason }, "email failed")
      return result.reason
    },

    /** Emails a colleague their invite link; false when they have to get it another way. */
    async sendInvite(
      invite: {
        id: string
        email: string
        token: string
        company: { id: string; name: string; status: string }
        inviterName: string | null
      },
      log: Log
    ): Promise<boolean> {
      // Only companies our team approved: until then anyone could use us to
      // email people at a company they don't belong to.
      if (invite.company.status !== "approved") return false
      const since = new Date(now() - DAY_MS).toISOString()
      if ((await store.invitesSince(invite.company.id, since)) >= INVITES_PER_DAY) return false
      const reason = await this.sendNow(
        {
          kind: "colleague_invite",
          to: invite.email,
          userId: null,
          dedupeKey: `colleague_invite:${invite.company.id}:${invite.id}`,
          data: {
            companyName: invite.company.name,
            inviterName: invite.inviterName,
            url: `${config.webUrl}/recruiter/join?token=${encodeURIComponent(invite.token)}`,
          },
        },
        log
      )
      return reason === null
    },

    /** The scheduled job: the day's summaries and alerts when they are due, then the queue. */
    async hourly(log: Log) {
      const { day, due, morning } = indiaDay(new Date(now()))
      let queued = due ? await store.queueDigests(day) : 0
      // The law asks for a postal address in emails like these.
      if (morning && config.postalAddress) queued += await store.queueJobAlerts(day)
      const outcome = await this.deliver(log, { forMs: 50_000 })
      await store.removeBefore(new Date(now() - LOG_KEEP_DAYS * DAY_MS).toISOString())
      return { queued, ...outcome }
    },
  }
}

export type Emailer = ReturnType<typeof createEmailer>

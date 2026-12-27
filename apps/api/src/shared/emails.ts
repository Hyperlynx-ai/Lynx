// GENERATED from packages/shared/src/emails.ts by scripts/shared-sync.mjs.
// Do not edit: change the original and run `pnpm shared:sync`.

import { z } from "zod"

/**
 * Emails (chunk 8.1, ADR 0016): the kinds of email a person can turn on and
 * off, and which of them each email belongs to.
 */

/**
 * What each choice covers, in the words of the settings page. Event emails
 * are on until someone turns them off; job alerts and the newsletter are off
 * until a candidate turns them on (policy PRIV-03).
 */
export const EMAIL_CATEGORIES = {
  application_updates: {
    label: "Application and interview updates",
    description: "A new stage on an application, or the result of an interview review.",
    role: "candidate",
  },
  job_invites: {
    label: "Invitations to apply",
    description: "A recruiter found your profile and invites you to apply for a job.",
    role: "candidate",
  },
  job_alerts: {
    label: "Matching jobs every 2 days",
    description: "Only roles that fit your profile, ranked by Lynx.",
    role: "candidate",
  },
  newsletter: {
    label: "The weekly newsletter",
    description: "Your best new jobs and one tip for your CV or interviews, every Tuesday.",
    role: "candidate",
  },
  applicant_digest: {
    label: "New applicants",
    description: "Once a day, how many people applied for each of your jobs.",
    role: "recruiter",
  },
  review_digest: {
    label: "Reviews waiting",
    description: "Once a day, when a company or an interview waits for a review.",
    role: "admin",
  },
} as const satisfies Record<
  string,
  { label: string; description: string; role: "candidate" | "recruiter" | "admin" }
>

export type EmailCategory = keyof typeof EMAIL_CATEGORIES
export const EMAIL_CATEGORY_KEYS = Object.keys(EMAIL_CATEGORIES) as EmailCategory[]
export const EmailCategory = z.enum(EMAIL_CATEGORY_KEYS as [EmailCategory, ...EmailCategory[]])

/** Wording version recorded with each change (bump when the texts above change). */
export const EMAIL_TEXT_VERSION = "2026-12-12"

/** One switch on the settings page. */
export const EmailChoice = z.object({ category: EmailCategory, enabled: z.boolean() })
export type EmailChoice = z.infer<typeof EmailChoice>

/**
 * Every email we send, and the choice that turns it off. Null: always sent,
 * because someone asked for it or an account can't work without it.
 */
export const EMAIL_KINDS = {
  application_status: "application_updates",
  interview_reviewed: "application_updates",
  job_invite: "job_invites",
  applicant_digest: "applicant_digest",
  review_digest: "review_digest",
  job_alert: "job_alerts",
  newsletter: "newsletter",
  company_approved: null,
  company_rejected: null,
  colleague_invite: null,
  test: null,
} as const satisfies Record<string, EmailCategory | null>

export type EmailKind = keyof typeof EMAIL_KINDS
export const EmailKind = z.enum(Object.keys(EMAIL_KINDS) as [EmailKind, ...EmailKind[]])

/** Our two sending addresses (owner, 2026-12-27, ADR 0016). */
export type EmailSender = "support" | "updates"

/**
 * Who an email comes from, by what it belongs to (EMAIL_KINDS): job alerts and
 * the newsletter from updates@, all others from support@. Someone who blocks
 * the newsletter still hears about their applications, and still gets a
 * password reset.
 */
export const emailSender = (category: EmailCategory | null): EmailSender =>
  category === "job_alerts" || category === "newsletter" ? "updates" : "support"

/** Names for the admin's send log. */
export const EMAIL_KIND_LABELS: Record<EmailKind, string> = {
  application_status: "Application update",
  interview_reviewed: "Interview reviewed",
  job_invite: "Invitation to apply",
  applicant_digest: "New applicants",
  review_digest: "Reviews waiting",
  job_alert: "Job alert",
  newsletter: "Newsletter",
  company_approved: "Company approved",
  company_rejected: "Company not approved",
  colleague_invite: "Colleague invite",
  test: "Test",
}

/** The longest note the team can put in a newsletter (8.3). */
export const NEWSLETTER_NOTE_MAX = 1000

export const EmailStatus = z.enum(["queued", "sending", "sent", "skipped", "failed"])
export type EmailStatus = z.infer<typeof EmailStatus>

/** Why an email wasn't sent, in the admin's words. Other codes come from Resend. */
export const EMAIL_REASONS: Record<string, string> = {
  turned_off: "The person turned these emails off",
  unconfirmed: "The address isn't confirmed",
  test_address: "A test address",
  not_allowed: "Not on the list of allowed addresses",
  no_account: "The account is gone",
  no_postal_address: "Our postal address is missing, and the law asks for it here",
  too_old: "Waited more than 3 days",
  interrupted: "Stopped half-way",
  daily_limit: "Today's limit is used up; sent tomorrow",
  no_answer: "Resend didn't answer",
  gave_up: "Resend didn't take it after 5 tries",
  render_failed: "The email couldn't be written",
}

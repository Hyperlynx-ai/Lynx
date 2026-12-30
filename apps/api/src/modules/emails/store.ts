import type { SupabaseClient } from "@supabase/supabase-js"

import type { EmailCategory, EmailKind, EmailStatus } from "../../shared/emails.js"
import type { AppRole } from "../auth/require-role.js"

/** A queued email taken for sending (public.emails_claim). */
export type ClaimedEmail = {
  id: string
  kind: EmailKind
  data: Record<string, unknown>
  attempts: number
  user_id: string | null
  /** The account's address; null when the account is gone. */
  email: string | null
  confirmed: boolean | null
  full_name: string | null
  turned_off: string[]
}

export type EmailRow = {
  id: string
  kind: EmailKind
  status: EmailStatus
  reason: string | null
  attempts: number
  created_at: string
  sent_at: string | null
}

export type EmailPatch = {
  status: EmailStatus
  reason?: string | null
  provider_id?: string | null
  send_after?: string
}

export type EmailSettingsRow = {
  role: AppRole
  /** Event emails the person changed; the others are on. */
  preferences: { category: EmailCategory; enabled: boolean }[]
  /** The opt-in emails; null for anyone without a candidate profile. */
  candidate: { job_alerts: boolean; newsletter: boolean } | null
}

/**
 * The email queue, which is also the send log, and each person's choices
 * (chunk 8.1). Uses the service role: routes check the caller first.
 */
export interface EmailStore {
  claim(limit: number, dailyLimit: number): Promise<ClaimedEmail[]>
  /** Logs an email sent at once; null when today's limit is used up. */
  start(
    input: {
      kind: EmailKind
      userId: string | null
      dedupeKey: string
      data: Record<string, unknown>
    },
    dailyLimit: number
  ): Promise<string | null>
  update(id: string, patch: EmailPatch): Promise<void>
  usedToday(): Promise<number>
  /** Invites emailed for a company since `since`. */
  invitesSince(companyId: string, since: string): Promise<number>
  queueDigests(day: string): Promise<number>
  /** Today's job alerts (8.2); returns how many. */
  queueJobAlerts(day: string): Promise<number>
  /** The team's note in the newsletter of that Tuesday (8.3), or null. */
  newsletterNote(issue: string): Promise<string | null>
  /** Saves the note; null removes it. */
  setNewsletterNote(issue: string, note: string | null, adminId: string): Promise<void>
  recent(limit: number): Promise<EmailRow[]>
  removeBefore(before: string): Promise<void>
  settings(userId: string): Promise<EmailSettingsRow | null>
  setPreference(
    userId: string,
    category: EmailCategory,
    enabled: boolean,
    textVersion: string
  ): Promise<void>
  /** For "Download my data". */
  sentTo(userId: string): Promise<EmailRow[]>
  /** For "Download my data": the jobs we emailed them and the newsletters' tips. */
  emailedContent(userId: string): Promise<EmailedContent>
}

export type EmailedContent = {
  jobs: { job_id: string; sent_at: string }[]
  tips: { issue_date: string; about: string; title: string }[]
}

const LOG_COLUMNS = "id, kind, status, reason, attempts, created_at, sent_at"

export function createSupabaseEmailStore(db: SupabaseClient): EmailStore {
  return {
    async claim(limit, dailyLimit) {
      const { data, error } = await db.rpc("emails_claim", {
        p_limit: limit,
        p_daily_limit: dailyLimit,
      })
      if (error) throw error
      return (data ?? []) as ClaimedEmail[]
    },
    async start({ kind, userId, dedupeKey, data: content }, dailyLimit) {
      const { data, error } = await db.rpc("emails_start", {
        p_kind: kind,
        p_user: userId,
        p_dedupe_key: dedupeKey,
        p_data: content,
        p_daily_limit: dailyLimit,
      })
      if (error) throw error
      return (data as string | null) ?? null
    },
    async update(id, patch) {
      const done = patch.status !== "queued" && patch.status !== "sending"
      const { error } = await db
        .from("emails")
        .update({
          ...patch,
          ...(patch.status === "sent" ? { sent_at: new Date().toISOString() } : {}),
          // Keep no content once it is sent or given up.
          ...(done ? { data: {} } : {}),
        })
        .eq("id", id)
      if (error) throw error
    },
    async usedToday() {
      const { data, error } = await db.rpc("emails_used_today")
      if (error) throw error
      return Number(data ?? 0)
    },
    async invitesSince(companyId, since) {
      const { count, error } = await db
        .from("emails")
        .select("id", { count: "exact", head: true })
        .eq("kind", "colleague_invite")
        .like("dedupe_key", `colleague_invite:${companyId}:%`)
        .gte("created_at", since)
      if (error) throw error
      return count ?? 0
    },
    async queueDigests(day) {
      const { data, error } = await db.rpc("emails_queue_digests", { p_day: day })
      if (error) throw error
      return Number(data ?? 0)
    },
    async queueJobAlerts(day) {
      const { data, error } = await db.rpc("emails_queue_job_alerts", { p_day: day })
      if (error) throw error
      return Number(data ?? 0)
    },
    async newsletterNote(issue) {
      const { data, error } = await db
        .from("newsletter_notes")
        .select("body")
        .eq("issue_date", issue)
        .maybeSingle()
      if (error) throw error
      return (data?.body as string | undefined) ?? null
    },
    async setNewsletterNote(issue, note, adminId) {
      const notes = db.from("newsletter_notes")
      const { error } = note
        ? await notes.upsert({
            issue_date: issue,
            body: note,
            updated_by: adminId,
            updated_at: new Date().toISOString(),
          })
        : await notes.delete().eq("issue_date", issue)
      if (error) throw error
    },
    async recent(limit) {
      const { data, error } = await db
        .from("emails")
        .select(LOG_COLUMNS)
        .order("created_at", { ascending: false })
        .limit(limit)
      if (error) throw error
      return (data ?? []) as EmailRow[]
    },
    async removeBefore(before) {
      const { error } = await db.from("emails").delete().lt("created_at", before)
      if (error) throw error
    },
    async settings(userId) {
      const [profile, preferences, candidate] = await Promise.all([
        db.from("profiles").select("role").eq("id", userId).maybeSingle(),
        db.from("email_preferences").select("category, enabled").eq("user_id", userId),
        db.from("candidates").select("job_alerts, newsletter").eq("user_id", userId).maybeSingle(),
      ])
      for (const { error } of [profile, preferences, candidate]) if (error) throw error
      if (!profile.data) return null
      return {
        role: profile.data.role as AppRole,
        preferences: (preferences.data ?? []) as EmailSettingsRow["preferences"],
        candidate: candidate.data as EmailSettingsRow["candidate"],
      }
    },
    async setPreference(userId, category, enabled, textVersion) {
      const { error } = await db.rpc("email_preference_set", {
        p_user: userId,
        p_category: category,
        p_enabled: enabled,
        p_text_version: textVersion,
      })
      if (error) throw error
    },
    async sentTo(userId) {
      const { data, error } = await db
        .from("emails")
        .select(LOG_COLUMNS)
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(1000)
      if (error) throw error
      return (data ?? []) as EmailRow[]
    },
    async emailedContent(userId) {
      const [jobs, tips] = await Promise.all([
        db
          .from("emailed_jobs")
          .select("job_id, sent_at")
          .eq("user_id", userId)
          .order("sent_at", { ascending: false })
          .limit(1000),
        db
          .from("newsletter_tips")
          .select("issue_date, about, title")
          .eq("user_id", userId)
          .order("issue_date", { ascending: false }),
      ])
      for (const { error } of [jobs, tips]) if (error) throw error
      return {
        jobs: (jobs.data ?? []) as EmailedContent["jobs"],
        tips: (tips.data ?? []) as EmailedContent["tips"],
      }
    },
  }
}

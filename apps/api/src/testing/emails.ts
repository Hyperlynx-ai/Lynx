/**
 * In-memory email queue and choices for API tests. Mirrors the database
 * functions in supabase/migrations/20261212180000_emails.sql. Never imported
 * by app code.
 */
import type { AppRole } from "../modules/auth/require-role.js"
import type {
  ClaimedEmail,
  EmailPatch,
  EmailRow,
  EmailSettingsRow,
  EmailStore,
} from "../modules/emails/store.js"

export function memoryEmails(roles: Record<string, AppRole> = {}) {
  /** Emails waiting to be claimed. */
  const queue: ClaimedEmail[] = []
  const log = new Map<string, EmailRow & EmailPatch & { dedupe_key?: string }>()
  const settings = new Map<string, EmailSettingsRow>()
  const digestDays: string[] = []
  const alertDays: string[] = []
  const notes = new Map<string, string>()
  let n = 0

  const add = (id: string, kind: EmailRow["kind"], status: EmailRow["status"], key?: string) =>
    log.set(id, {
      id,
      kind,
      status,
      reason: null,
      attempts: 1,
      created_at: new Date().toISOString(),
      sent_at: null,
      dedupe_key: key,
    })

  const used = () => [...log.values()].filter((e) => /^(sent|sending)$/.test(e.status)).length

  const store: EmailStore = {
    async claim(limit, dailyLimit) {
      const rows = queue.splice(0, Math.max(0, Math.min(limit, dailyLimit - used())))
      for (const row of rows) add(row.id, row.kind, "sending")
      return rows
    },
    async start({ kind, dedupeKey }, dailyLimit) {
      if (used() >= dailyLimit) return null
      const id = `direct-${++n}`
      add(id, kind, "sending", dedupeKey)
      return id
    },
    async update(id, patch) {
      Object.assign(log.get(id)!, patch)
    },
    async usedToday() {
      return used()
    },
    async invitesSince(companyId) {
      return [...log.values()].filter((e) =>
        e.dedupe_key?.startsWith(`colleague_invite:${companyId}:`)
      ).length
    },
    async queueDigests(day) {
      digestDays.push(day)
      return 0
    },
    async queueJobAlerts(day) {
      alertDays.push(day)
      return 0
    },
    async newsletterNote(issue) {
      return notes.get(issue) ?? null
    },
    async setNewsletterNote(issue, note) {
      if (note) notes.set(issue, note)
      else notes.delete(issue)
    },
    async recent(limit) {
      return [...log.values()].reverse().slice(0, limit)
    },
    async removeBefore() {},
    async settings(userId) {
      const role = roles[userId] ?? "candidate"
      return settings.get(userId) ?? { role, preferences: [], candidate: null }
    },
    async setPreference(userId, category, enabled) {
      const mine = (await store.settings(userId))!
      if (category === "job_alerts" || category === "newsletter") {
        settings.set(userId, { ...mine, candidate: { ...mine.candidate!, [category]: enabled } })
        return
      }
      const others = mine.preferences.filter((p) => p.category !== category)
      settings.set(userId, { ...mine, preferences: [...others, { category, enabled }] })
    },
    async sentTo() {
      return []
    },
    async emailedContent() {
      return { jobs: [], tips: [] }
    },
  }
  return { store, queue, log, settings, digestDays, alertDays, notes }
}

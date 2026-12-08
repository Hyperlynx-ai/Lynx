/**
 * In-memory applications and notifications for API tests. Mirrors the rules
 * of public.application_create (covered by pgTAP too). Never imported by app
 * code.
 */
import type { ApplicationStage } from "../shared/applications.js"
import {
  ApplicationError,
  type ApplicationRow,
  type ApplicationStore,
  type NotificationRow,
} from "../modules/applications/store.js"

export type MemoryPosting = {
  id: string
  jobId: string
  companyId: string
  title: string
  companyName: string
  questions: string[]
  open: boolean
  /** The job asks for a Lynx interview before applying (5.7). */
  requireInterview?: boolean
}

export function memoryApplications(options: {
  postings: MemoryPosting[]
  /** cv version id -> owner */
  cvVersions: Record<string, string>
  candidates?: Record<string, { full_name: string; email: string; phone?: string }>
  matching?: Record<string, string>
  /** The candidate's job interview that counts for a posting (5.7), as the database finds it. */
  takenInterview?: (userId: string, postingId: string) => Promise<string | null>
}) {
  const rows: ApplicationRow[] = []
  const events: { application_id: string; kind: string; stage: string | null; actor: string }[] = []
  const notes: (NotificationRow & { user_id: string })[] = []
  let n = 0
  const uuid = () => `00000000-0000-4000-8c00-${String(++n).padStart(12, "0")}`
  const now = () => new Date(Date.UTC(2026, 10, 29, 2, 0, n++)).toISOString()
  const people = options.candidates ?? {}
  const byJob = (jobId: string) => options.postings.find((p) => p.jobId === jobId)

  const store: ApplicationStore = {
    async applyContext(userId, jobId) {
      const p = byJob(jobId)
      if (!p) return null
      const existing = rows.find((r) => r.posting_id === p.id && r.candidate_id === userId)
      return {
        posting: {
          id: p.id,
          title: p.title,
          company_name: p.companyName,
          screening_questions: p.questions,
          require_interview: p.requireInterview ?? false,
          open: p.open,
        },
        cv_versions: Object.entries(options.cvVersions)
          .filter(([, owner]) => owner === userId)
          .map(([id], i) => ({
            id,
            label: null,
            version: i + 1,
            file_name: "cv.pdf",
            created_at: now(),
          })),
        matching_cv_version_id: options.matching?.[userId] ?? null,
        existing: existing
          ? {
              id: existing.id,
              stage: existing.stage,
              created_at: existing.created_at,
              withdrawn_at: existing.withdrawn_at,
            }
          : null,
      }
    },
    async create(userId, postingId, cvVersionId, answers, note) {
      const p = options.postings.find((x) => x.id === postingId)
      if (!p || !p.open) throw new ApplicationError("job_not_open")
      if (options.cvVersions[cvVersionId] !== userId) throw new ApplicationError("cv_not_yours")
      if (answers.length !== p.questions.length) throw new ApplicationError("answers_mismatch")
      if (rows.some((r) => r.posting_id === postingId && r.candidate_id === userId)) {
        throw new ApplicationError("already_applied")
      }
      const taken = p.requireInterview
        ? ((await options.takenInterview?.(userId, postingId)) ?? null)
        : null
      if (p.requireInterview && !taken) throw new ApplicationError("interview_required")
      const row: ApplicationRow = {
        id: uuid(),
        posting_id: postingId,
        company_id: p.companyId,
        candidate_id: userId,
        cv_version_id: cvVersionId,
        note,
        answers: p.questions.map((question, i) => ({ question, answer: answers[i]! })),
        interview_id: taken,
        stage: "new",
        stage_changed_at: null,
        withdrawn_at: null,
        created_at: now(),
      }
      rows.push(row)
      events.push({ application_id: row.id, kind: "applied", stage: "new", actor: userId })
      return row.id
    },
    async listForCandidate(userId) {
      return rows
        .filter((r) => r.candidate_id === userId)
        .map((r) => {
          const p = options.postings.find((x) => x.id === r.posting_id)!
          return {
            ...r,
            job: {
              title: p.title,
              status: p.open ? "published" : "closed",
              job_id: p.jobId,
              company_name: p.companyName,
              company_logo_path: null,
            },
          }
        })
    },
    async withdraw(userId, id) {
      const r = rows.find((x) => x.id === id && x.candidate_id === userId)
      if (!r || r.withdrawn_at || !["new", "shortlisted"].includes(r.stage)) return false
      r.withdrawn_at = now()
      events.push({ application_id: id, kind: "withdrawn", stage: null, actor: userId })
      return true
    },
    async listForPosting(companyId, postingId) {
      return rows
        .filter((r) => r.company_id === companyId && r.posting_id === postingId)
        .map((r) => ({
          ...r,
          candidate: {
            full_name: people[r.candidate_id]?.full_name ?? null,
            current_location: "Kochi, India",
            target_roles: ["Data Analyst"],
            experience_level: "junior",
          },
        }))
    },
    async getForCompany(companyId, id) {
      const r = rows.find((x) => x.id === id && x.company_id === companyId)
      if (!r) return null
      const p = options.postings.find((x) => x.id === r.posting_id)!
      return {
        ...r,
        posting_title: p.title,
        candidate: {
          full_name: people[r.candidate_id]?.full_name ?? null,
          current_location: "Kochi, India",
          target_roles: ["Data Analyst"],
          experience_level: "junior",
        },
        candidate_details: {
          email: people[r.candidate_id]?.email ?? null,
          phone: people[r.candidate_id]?.phone ?? null,
          phone_is_whatsapp: true,
          countries: ["AE"],
          education_level: "bachelors",
          visa_status: "needs_sponsorship",
          pathways: ["first_job"],
        },
        cv: r.cv_version_id
          ? { label: null, version: 1, file_name: "cv.pdf", data: { basics: { name: "Test" } } }
          : null,
        events: events
          .filter((e) => e.application_id === id)
          .map((e) => ({
            kind: e.kind,
            stage: e.stage,
            created_at: now(),
            by_candidate: e.actor === r.candidate_id,
          })),
      }
    },
    async setStage(companyId, id, stage: ApplicationStage, actorId) {
      const r = rows.find((x) => x.id === id && x.company_id === companyId && !x.withdrawn_at)
      if (!r) return null
      r.stage = stage
      r.stage_changed_at = now()
      events.push({ application_id: id, kind: "stage", stage, actor: actorId })
      return r
    },
    async notifications(userId, limit) {
      return notes.filter((x) => x.user_id === userId).slice(0, limit)
    },
    async unreadCount(userId) {
      return notes.filter((x) => x.user_id === userId && !x.read_at).length
    },
    async markAllRead(userId) {
      for (const x of notes) if (x.user_id === userId) x.read_at ??= now()
    },
  }
  const notify = (userId: string, title: string) =>
    notes.push({
      id: uuid(),
      user_id: userId,
      kind: "application_status",
      title,
      body: null,
      href: "/app/applications",
      read_at: null,
      created_at: now(),
    })
  return { store, rows, events, notify }
}

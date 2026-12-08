import type { SupabaseClient } from "@supabase/supabase-js"

import type { ApplicationStage } from "../../shared/applications.js"

/** Refusals from public.application_create, by their message. */
export class ApplicationError extends Error {
  constructor(
    readonly reason:
      | "not_a_candidate"
      | "job_not_open"
      | "cv_not_yours"
      | "answers_mismatch"
      | "already_applied"
      | "interview_required"
  ) {
    super(reason)
  }
}

const REASONS = [
  "not_a_candidate",
  "job_not_open",
  "cv_not_yours",
  "answers_mismatch",
  "already_applied",
  "interview_required",
] as const

export type ApplicationRow = {
  id: string
  posting_id: string
  company_id: string
  candidate_id: string
  cv_version_id: string | null
  note: string | null
  answers: { question: string; answer: string }[]
  /** The job interview the application carries (5.7), when the job asked for one. */
  interview_id: string | null
  stage: ApplicationStage
  stage_changed_at: string | null
  withdrawn_at: string | null
  created_at: string
}

/** The job an application belongs to, as its candidate sees it. */
export type CandidateApplicationRow = ApplicationRow & {
  job: {
    title: string
    status: string
    job_id: string | null
    company_name: string
    company_logo_path: string | null
  }
}

/** One applicant in a job's pipeline (compact). */
export type ApplicantRow = ApplicationRow & {
  candidate: {
    full_name: string | null
    current_location: string | null
    target_roles: string[]
    experience_level: string | null
  }
}

/** Everything the company sees about one applicant (applying is consent, ADR 0012). */
export type ApplicantDetailsRow = ApplicantRow & {
  posting_title: string
  candidate_details: {
    email: string | null
    phone: string | null
    phone_is_whatsapp: boolean
    countries: string[]
    education_level: string | null
    visa_status: string | null
    pathways: string[]
  }
  cv: { label: string | null; version: number; file_name: string | null; data: unknown } | null
  events: { kind: string; stage: string | null; created_at: string; by_candidate: boolean }[]
}

export type ApplyContext = {
  posting: {
    id: string
    title: string
    company_name: string
    screening_questions: string[]
    require_interview: boolean
    open: boolean
  }
  cv_versions: {
    id: string
    label: string | null
    version: number
    file_name: string
    created_at: string
  }[]
  matching_cv_version_id: string | null
  existing: Pick<ApplicationRow, "id" | "stage" | "created_at" | "withdrawn_at"> | null
}

export type NotificationRow = {
  id: string
  kind: string
  title: string
  body: string | null
  href: string | null
  read_at: string | null
  created_at: string
}

/**
 * Applications and notifications (chunk 4.3). Uses the service role: every
 * method filters by the caller (candidate id or company id) that the route
 * checked first; row-level security is the second line (ADR 0012).
 */
export interface ApplicationStore {
  applyContext(userId: string, jobId: string): Promise<ApplyContext | null>
  /** Throws ApplicationError. Returns the new application's id. */
  create(
    userId: string,
    postingId: string,
    cvVersionId: string,
    answers: string[],
    note: string | null
  ): Promise<string>
  listForCandidate(userId: string): Promise<CandidateApplicationRow[]>
  withdraw(userId: string, applicationId: string): Promise<boolean>
  listForPosting(companyId: string, postingId: string): Promise<ApplicantRow[]>
  getForCompany(companyId: string, applicationId: string): Promise<ApplicantDetailsRow | null>
  /** Null if not found or withdrawn. */
  setStage(
    companyId: string,
    applicationId: string,
    stage: ApplicationStage,
    actorId: string
  ): Promise<ApplicationRow | null>
  notifications(userId: string, limit: number): Promise<NotificationRow[]>
  unreadCount(userId: string): Promise<number>
  markAllRead(userId: string): Promise<void>
}

const APPLICATION_COLUMNS =
  "id, posting_id, company_id, candidate_id, cv_version_id, note, answers, interview_id, stage," +
  " stage_changed_at, withdrawn_at, created_at"

const answersOf = (value: unknown) =>
  Array.isArray(value) ? (value as { question: string; answer: string }[]) : []

export function createSupabaseApplicationStore(db: SupabaseClient): ApplicationStore {
  async function candidates(ids: string[]) {
    const map = new Map<string, ApplicantRow["candidate"]>()
    if (!ids.length) return map
    const [profiles, cands] = await Promise.all([
      db.from("profiles").select("id, full_name").in("id", ids),
      db
        .from("candidates")
        .select("user_id, current_location, target_roles, experience_level")
        .in("user_id", ids),
    ])
    if (profiles.error) throw profiles.error
    if (cands.error) throw cands.error
    for (const id of ids) {
      const p = profiles.data?.find((r) => r.id === id)
      const c = cands.data?.find((r) => r.user_id === id)
      map.set(id, {
        full_name: (p?.full_name as string | null) ?? null,
        current_location: (c?.current_location as string | null) ?? null,
        target_roles: (c?.target_roles as string[] | null) ?? [],
        experience_level: (c?.experience_level as string | null) ?? null,
      })
    }
    return map
  }

  return {
    async applyContext(userId, jobId) {
      const { data: posting, error } = await db
        .from("job_postings")
        .select(
          "id, title, status, deadline, screening_questions, require_interview, companies(name, status)"
        )
        .eq("job_id", jobId)
        .maybeSingle()
      if (error) throw error
      if (!posting) return null
      const p = posting as unknown as {
        id: string
        title: string
        status: string
        deadline: string | null
        screening_questions: string[]
        require_interview: boolean
        companies: { name: string; status: string } | null
      }
      const [versions, candidate, existing] = await Promise.all([
        db
          .from("cv_versions")
          .select("id, label, version, created_at, cvs!inner(file_name, status)")
          .eq("user_id", userId)
          .eq("cvs.status", "parsed")
          .order("created_at", { ascending: false })
          .limit(50),
        db.from("candidates").select("matching_cv_version_id").eq("user_id", userId).maybeSingle(),
        db
          .from("applications")
          .select("id, stage, created_at, withdrawn_at")
          .eq("posting_id", p.id)
          .eq("candidate_id", userId)
          .maybeSingle(),
      ])
      for (const r of [versions, candidate, existing]) if (r.error) throw r.error
      const today = new Date().toISOString().slice(0, 10)
      return {
        posting: {
          id: p.id,
          title: p.title,
          company_name: p.companies?.name ?? "",
          screening_questions: Array.isArray(p.screening_questions) ? p.screening_questions : [],
          require_interview: p.require_interview,
          open:
            p.status === "published" &&
            p.companies?.status === "approved" &&
            (!p.deadline || p.deadline >= today),
        },
        cv_versions: (
          (versions.data ?? []) as unknown as {
            id: string
            label: string | null
            version: number
            created_at: string
            cvs: { file_name: string } | null
          }[]
        ).map((v) => ({
          id: v.id,
          label: v.label,
          version: v.version,
          created_at: v.created_at,
          file_name: v.cvs?.file_name ?? "CV",
        })),
        matching_cv_version_id:
          (candidate.data as { matching_cv_version_id: string | null } | null)
            ?.matching_cv_version_id ?? null,
        existing: (existing.data as ApplyContext["existing"]) ?? null,
      }
    },

    async create(userId, postingId, cvVersionId, answers, note) {
      const { data, error } = await db.rpc("application_create", {
        p_user: userId,
        p_posting: postingId,
        p_cv_version: cvVersionId,
        p_answers: answers,
        p_note: note,
      })
      if (error) {
        const reason = REASONS.find((r) => error.message === r)
        if (reason) throw new ApplicationError(reason)
        if (error.code === "23505") throw new ApplicationError("already_applied")
        throw error
      }
      return String(data)
    },

    async listForCandidate(userId) {
      const { data, error } = await db
        .from("applications")
        .select(
          `${APPLICATION_COLUMNS}, job_postings(title, status, job_id, companies(name, logo_path))`
        )
        .eq("candidate_id", userId)
        .order("created_at", { ascending: false })
        .limit(200)
      if (error) throw error
      return (
        (data ?? []) as unknown as (ApplicationRow & {
          job_postings: {
            title: string
            status: string
            job_id: string | null
            companies: { name: string; logo_path: string | null } | null
          } | null
        })[]
      ).map(({ job_postings: jp, ...row }) => ({
        ...row,
        answers: answersOf(row.answers),
        job: {
          title: jp?.title ?? "",
          status: jp?.status ?? "closed",
          job_id: jp?.job_id ?? null,
          company_name: jp?.companies?.name ?? "",
          company_logo_path: jp?.companies?.logo_path ?? null,
        },
      }))
    },

    async withdraw(userId, applicationId) {
      const { data, error } = await db
        .from("applications")
        .update({ withdrawn_at: new Date().toISOString() })
        .eq("id", applicationId)
        .eq("candidate_id", userId)
        .is("withdrawn_at", null)
        .in("stage", ["new", "shortlisted"])
        .select("id")
      if (error) throw error
      if (!(data ?? []).length) return false
      const { error: eventError } = await db
        .from("application_events")
        .insert({ application_id: applicationId, actor_id: userId, kind: "withdrawn" })
      if (eventError) throw eventError
      return true
    },

    async listForPosting(companyId, postingId) {
      const { data, error } = await db
        .from("applications")
        .select(APPLICATION_COLUMNS)
        .eq("company_id", companyId)
        .eq("posting_id", postingId)
        .order("created_at", { ascending: true })
        .limit(500)
      if (error) throw error
      const rows = (data ?? []) as unknown as ApplicationRow[]
      const who = await candidates([...new Set(rows.map((r) => r.candidate_id))])
      return rows.map((r) => ({
        ...r,
        answers: answersOf(r.answers),
        candidate: who.get(r.candidate_id)!,
      }))
    },

    async getForCompany(companyId, applicationId) {
      const { data, error } = await db
        .from("applications")
        .select(`${APPLICATION_COLUMNS}, job_postings(title)`)
        .eq("company_id", companyId)
        .eq("id", applicationId)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      const { job_postings: jp, ...row } = data as unknown as ApplicationRow & {
        job_postings: { title: string } | null
      }
      const [who, details, user, cv, events] = await Promise.all([
        candidates([row.candidate_id]),
        db
          .from("candidates")
          .select("countries, education_level, visa_status, pathways, phone, phone_is_whatsapp")
          .eq("user_id", row.candidate_id)
          .maybeSingle(),
        db.auth.admin.getUserById(row.candidate_id),
        row.cv_version_id
          ? db
              .from("cv_versions")
              .select("label, version, data, cvs(file_name)")
              .eq("id", row.cv_version_id)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        db
          .from("application_events")
          .select("kind, stage, created_at, actor_id")
          .eq("application_id", row.id)
          .order("created_at"),
      ])
      for (const r of [details, cv, events]) if (r.error) throw r.error
      const d = details.data as {
        countries: string[] | null
        education_level: string | null
        visa_status: string | null
        pathways: string[] | null
        phone: string | null
        phone_is_whatsapp: boolean
      } | null
      const v = cv.data as {
        label: string | null
        version: number
        data: unknown
        cvs: { file_name: string } | null
      } | null
      return {
        ...row,
        answers: answersOf(row.answers),
        posting_title: jp?.title ?? "",
        candidate: who.get(row.candidate_id)!,
        candidate_details: {
          email: user.data?.user?.email ?? null,
          phone: d?.phone ?? null,
          phone_is_whatsapp: d?.phone_is_whatsapp ?? false,
          countries: d?.countries ?? [],
          education_level: d?.education_level ?? null,
          visa_status: d?.visa_status ?? null,
          pathways: d?.pathways ?? [],
        },
        cv: v
          ? {
              label: v.label,
              version: v.version,
              file_name: v.cvs?.file_name ?? null,
              data: v.data,
            }
          : null,
        events: (
          (events.data ?? []) as {
            kind: string
            stage: string | null
            created_at: string
            actor_id: string | null
          }[]
        ).map((e) => ({
          kind: e.kind,
          stage: e.stage,
          created_at: e.created_at,
          by_candidate: e.actor_id === row.candidate_id,
        })),
      }
    },

    async setStage(companyId, applicationId, stage, actorId) {
      const { data, error } = await db
        .from("applications")
        .update({ stage, stage_changed_at: new Date().toISOString() })
        .eq("id", applicationId)
        .eq("company_id", companyId)
        .is("withdrawn_at", null)
        .select(APPLICATION_COLUMNS)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      const { error: eventError } = await db
        .from("application_events")
        .insert({ application_id: applicationId, actor_id: actorId, kind: "stage", stage })
      if (eventError) throw eventError
      return {
        ...(data as unknown as ApplicationRow),
        answers: answersOf((data as unknown as ApplicationRow).answers),
      }
    },

    async notifications(userId, limit) {
      const { data, error } = await db
        .from("notifications")
        .select("id, kind, title, body, href, read_at, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(limit)
      if (error) throw error
      return (data ?? []) as NotificationRow[]
    },

    async unreadCount(userId) {
      const { count, error } = await db
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .is("read_at", null)
      if (error) throw error
      return count ?? 0
    },

    async markAllRead(userId) {
      const { error } = await db
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("user_id", userId)
        .is("read_at", null)
      if (error) throw error
    },
  }
}

import type { SupabaseClient } from "@supabase/supabase-js"

import type { PostingStatus } from "../../shared/postings.js"

/** One row of public.job_postings (see supabase/migrations/*_job_postings.sql). */
export type PostingRow = {
  id: string
  company_id: string
  status: PostingStatus
  title: string
  employment_type: string
  field: string
  seniority: string
  country: string | null
  city: string | null
  remote: boolean
  salary_min: number | null
  salary_max: number | null
  salary_currency: string | null
  salary_period: string | null
  description: string
  deadline: string | null
  screening_questions: string[]
  require_interview: boolean
  job_id: string | null
  /** Applications received (list() only). */
  applicant_count?: number
  published_at: string | null
  closed_at: string | null
  created_at: string
  updated_at: string
}

/** The columns the job form writes. */
export type PostingFields = Omit<
  PostingRow,
  | "id"
  | "company_id"
  | "status"
  | "job_id"
  | "published_at"
  | "closed_at"
  | "created_at"
  | "updated_at"
>

/** What candidates see about an affiliated job's posting and company. */
export type PublicPosting = {
  posting: Pick<PostingRow, "id" | "screening_questions" | "require_interview" | "status">
  company: {
    id: string
    name: string
    website: string
    about: string | null
    country: string | null
    logo_path: string | null
  }
}

/**
 * Job postings (chunk 4.2). Uses the service role: every recruiter route
 * passes the caller's company id, checked from their membership first, so a
 * recruiter only ever touches their own company's postings (ADR 0012).
 */
export interface PostingStore {
  list(companyId: string): Promise<PostingRow[]>
  get(companyId: string, id: string): Promise<PostingRow | null>
  create(companyId: string, userId: string, fields: PostingFields): Promise<PostingRow>
  update(companyId: string, id: string, fields: PostingFields): Promise<PostingRow | null>
  setStatus(companyId: string, id: string, status: PostingStatus): Promise<PostingRow | null>
  /** Drafts only; returns false otherwise. */
  removeDraft(companyId: string, id: string): Promise<boolean>
  /** The posting and company behind an affiliated job in the feed (published or not). */
  publicByJobId(jobId: string): Promise<PublicPosting | null>
}

const COLUMNS =
  "id, company_id, status, title, employment_type, field, seniority, country, city, remote," +
  " salary_min, salary_max, salary_currency, salary_period, description, deadline," +
  " screening_questions, require_interview, job_id, published_at, closed_at, created_at, updated_at"

const toRow = (data: unknown) => {
  const row = data as PostingRow
  return {
    ...row,
    salary_min: row.salary_min === null ? null : Number(row.salary_min),
    salary_max: row.salary_max === null ? null : Number(row.salary_max),
    screening_questions: Array.isArray(row.screening_questions) ? row.screening_questions : [],
  }
}

export function createSupabasePostingStore(db: SupabaseClient): PostingStore {
  return {
    async list(companyId) {
      const { data, error } = await db
        .from("job_postings")
        .select(`${COLUMNS}, applications(count)`)
        .eq("company_id", companyId)
        .order("updated_at", { ascending: false })
        .limit(200)
      if (error) throw error
      return (data ?? []).map((raw) => {
        const { applications, ...row } = raw as unknown as Record<string, unknown> & {
          applications: { count: number }[] | null
        }
        return { ...toRow(row), applicant_count: applications?.[0]?.count ?? 0 }
      })
    },
    async get(companyId, id) {
      const { data, error } = await db
        .from("job_postings")
        .select(COLUMNS)
        .eq("company_id", companyId)
        .eq("id", id)
        .maybeSingle()
      if (error) throw error
      return data ? toRow(data) : null
    },
    async create(companyId, userId, fields) {
      const { data, error } = await db
        .from("job_postings")
        .insert({ ...fields, company_id: companyId, created_by: userId })
        .select(COLUMNS)
        .single()
      if (error) throw error
      return toRow(data)
    },
    async update(companyId, id, fields) {
      const { data, error } = await db
        .from("job_postings")
        .update(fields)
        .eq("company_id", companyId)
        .eq("id", id)
        .select(COLUMNS)
        .maybeSingle()
      if (error) throw error
      return data ? toRow(data) : null
    },
    async setStatus(companyId, id, status) {
      const { data, error } = await db
        .from("job_postings")
        .update({ status })
        .eq("company_id", companyId)
        .eq("id", id)
        .select(COLUMNS)
        .maybeSingle()
      if (error) throw error
      return data ? toRow(data) : null
    },
    async removeDraft(companyId, id) {
      const { data, error } = await db
        .from("job_postings")
        .delete()
        .eq("company_id", companyId)
        .eq("id", id)
        .eq("status", "draft")
        .is("job_id", null)
        .select("id")
      if (error) throw error
      return (data ?? []).length > 0
    },
    async publicByJobId(jobId) {
      const { data, error } = await db
        .from("job_postings")
        .select(
          "id, status, screening_questions, require_interview," +
            " companies(id, name, website, about, country, logo_path)"
        )
        .eq("job_id", jobId)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      const row = data as unknown as PublicPosting["posting"] & {
        companies: PublicPosting["company"] | null
      }
      if (!row.companies) return null
      return {
        posting: {
          id: row.id,
          status: row.status,
          screening_questions: Array.isArray(row.screening_questions)
            ? row.screening_questions
            : [],
          require_interview: row.require_interview,
        },
        company: row.companies,
      }
    },
  }
}

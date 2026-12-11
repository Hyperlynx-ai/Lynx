import type { SupabaseClient } from "@supabase/supabase-js"

import type { ResultRow } from "../search/store.js"

/**
 * Full candidate profiles, shortlists and invitations to apply (chunk 6.3,
 * ADR 0014). The admin client calls the database's functions, which check
 * again that the recruiter belongs to an approved company; routes check it
 * first. Every method filters by the caller's company.
 */

/** An opening of a full profile, as the database decided it. */
export type OpenRow = {
  allowed: boolean
  /** The candidate applied to one of the company's jobs (never counted). */
  applicant: boolean
  /** This opening took one of the day's views. */
  counted: boolean
  used: number
  /** When the oldest counted view frees up (null when none is counted). */
  next_free_at: string | null
}

export type QuotaRow = { used: number; next_free_at: string | null }

/** Everything a recruiter may see about a findable candidate. */
export type ProfileRow = {
  full_name: string | null
  /** Shown only when the candidate shares contact details or applied to the company. */
  email: string | null
  phone: string | null
  phone_is_whatsapp: boolean
  show_contact: boolean
  current_location: string | null
  target_roles: string[]
  experience_level: string | null
  education_level: string | null
  countries: string[]
  visa_status: string | null
  pathways: string[]
  headline: string | null
  skills: string[]
  languages: string[]
  years_experience: number | null
  /** The CV search was built from (the matching CV). */
  cv: { label: string | null; version: number; file_name: string | null; data: unknown } | null
}

export type CompanyApplicationRow = {
  id: string
  posting_id: string
  posting_title: string
  stage: string
  withdrawn_at: string | null
  created_at: string
}

export type InviteRow = { posting_id: string; posting_title: string; created_at: string }

export type ShortlistSummaryRow = {
  id: string
  name: string
  candidates: number
  updated_at: string
}

export type ShortlistRow = { id: string; name: string; created_at: string; updated_at: string }

export type ShortlistEntryRow = Omit<ResultRow, "rank" | "similarity" | "fit" | "reason"> & {
  added_at: string
}

export type AddResult = "added" | "exists" | "full" | "not_found"

/** Refusals from public.candidate_invite and public.shortlist_create, by their message. */
export class ProfileError extends Error {
  constructor(
    readonly reason:
      | "not_found"
      | "job_not_open"
      | "already_applied"
      | "already_invited"
      | "invite_limit"
      | "shortlist_limit"
  ) {
    super(reason)
  }
}

const REASONS = [
  "not_found",
  "job_not_open",
  "already_applied",
  "already_invited",
  "invite_limit",
  "shortlist_limit",
] as const

const asError = (error: { message: string }) => {
  const reason = REASONS.find((r) => error.message === r)
  return reason ? new ProfileError(reason) : error
}

export interface CandidateProfileStore {
  quota(recruiterId: string): Promise<QuotaRow>
  /** Logs an opening and decides it; null when the candidate can't be found. */
  open(
    recruiterId: string,
    candidateId: string,
    searchId: string | null,
    limit: number
  ): Promise<OpenRow | null>
  /**
   * The candidate's profile, with contact details when they share them with
   * recruiters or applied to the caller's company (`applicant`).
   */
  profile(candidateId: string, applicant: boolean): Promise<ProfileRow | null>
  applications(companyId: string, candidateId: string): Promise<CompanyApplicationRow[]>
  invites(companyId: string, candidateId: string): Promise<InviteRow[]>
  /** Throws ProfileError. Returns the invitation's id. */
  invite(
    recruiterId: string,
    candidateId: string,
    postingId: string,
    limit: number
  ): Promise<string>
  shortlists(recruiterId: string): Promise<ShortlistSummaryRow[]>
  /** The company's shortlists that hold the candidate. */
  shortlistsWith(companyId: string, candidateId: string): Promise<string[]>
  shortlist(companyId: string, id: string): Promise<ShortlistRow | null>
  /** Throws ProfileError("shortlist_limit"). */
  createShortlist(recruiterId: string, name: string, max: number): Promise<ShortlistRow>
  deleteShortlist(companyId: string, id: string): Promise<boolean>
  entries(id: string, recruiterId: string): Promise<ShortlistEntryRow[]>
  add(id: string, candidateId: string, recruiterId: string, max: number): Promise<AddResult>
  remove(companyId: string, id: string, candidateId: string): Promise<boolean>
}

const SHORTLIST_COLUMNS = "id, name, created_at, updated_at"

export function createSupabaseCandidateProfileStore(db: SupabaseClient): CandidateProfileStore {
  async function shortlist(companyId: string, id: string) {
    const { data, error } = await db
      .from("shortlists")
      .select(SHORTLIST_COLUMNS)
      .eq("id", id)
      .eq("company_id", companyId)
      .maybeSingle()
    if (error) throw error
    return (data as ShortlistRow | null) ?? null
  }

  return {
    async quota(recruiterId) {
      const { data, error } = await db.rpc("candidate_profile_quota", { p_recruiter: recruiterId })
      if (error) throw error
      const row = (data as QuotaRow[] | null)?.[0]
      return { used: row?.used ?? 0, next_free_at: row?.next_free_at ?? null }
    },

    async open(recruiterId, candidateId, searchId, limit) {
      const { data, error } = await db.rpc("candidate_profile_open", {
        p_recruiter: recruiterId,
        p_candidate: candidateId,
        p_search: searchId,
        p_limit: limit,
      })
      if (error) throw error
      return (data as OpenRow[] | null)?.[0] ?? null
    },

    async profile(candidateId, applicant) {
      const [person, candidate, index] = await Promise.all([
        db.from("profiles").select("full_name").eq("id", candidateId).maybeSingle(),
        db
          .from("candidates")
          // One literal: supabase-js reads the columns from its type, and "a" + "b" is a string.
          .select(
            "current_location, target_roles, experience_level, education_level, countries, visa_status, pathways, phone, phone_is_whatsapp, show_contact_to_recruiters"
          )
          .eq("user_id", candidateId)
          .maybeSingle(),
        db
          .from("candidate_search")
          .select("headline, skills, languages, years_experience, cv_version_id")
          .eq("user_id", candidateId)
          .maybeSingle(),
      ])
      for (const r of [person, candidate, index]) if (r.error) throw r.error
      const c = candidate.data as {
        current_location: string | null
        target_roles: string[] | null
        experience_level: string | null
        education_level: string | null
        countries: string[] | null
        visa_status: string | null
        pathways: string[] | null
        phone: string | null
        phone_is_whatsapp: boolean
        show_contact_to_recruiters: boolean
      } | null
      if (!c) return null
      const withContact = applicant || c.show_contact_to_recruiters
      const email = withContact
        ? ((await db.auth.admin.getUserById(candidateId)).data?.user?.email ?? null)
        : null
      const i = index.data as {
        headline: string | null
        skills: string[] | null
        languages: string[] | null
        years_experience: number | string | null
        cv_version_id: string | null
      } | null
      let cv: ProfileRow["cv"] = null
      if (i?.cv_version_id) {
        const version = await db
          .from("cv_versions")
          .select("label, version, data, cvs(file_name)")
          .eq("id", i.cv_version_id)
          .eq("user_id", candidateId)
          .maybeSingle()
        if (version.error) throw version.error
        // PostgREST returns the CV as one object (many-to-one); the untyped
        // client calls it an array, so take either.
        const v = version.data as {
          label: string | null
          version: number
          data: unknown
          cvs: { file_name: string } | { file_name: string }[] | null
        } | null
        const file = Array.isArray(v?.cvs) ? v.cvs[0] : v?.cvs
        cv = v
          ? {
              label: v.label,
              version: v.version,
              file_name: file?.file_name ?? null,
              data: v.data,
            }
          : null
      }
      return {
        full_name: (person.data as { full_name: string | null } | null)?.full_name ?? null,
        email,
        phone: withContact ? c.phone : null,
        phone_is_whatsapp: withContact ? c.phone_is_whatsapp : false,
        show_contact: c.show_contact_to_recruiters,
        current_location: c.current_location,
        target_roles: c.target_roles ?? [],
        experience_level: c.experience_level,
        education_level: c.education_level,
        countries: c.countries ?? [],
        visa_status: c.visa_status,
        pathways: c.pathways ?? [],
        headline: i?.headline ?? null,
        skills: i?.skills ?? [],
        languages: i?.languages ?? [],
        years_experience:
          i?.years_experience === null || i?.years_experience === undefined
            ? null
            : Number(i.years_experience),
        cv,
      }
    },

    async applications(companyId, candidateId) {
      const { data, error } = await db
        .from("applications")
        .select("id, posting_id, stage, withdrawn_at, created_at, job_postings(title)")
        .eq("company_id", companyId)
        .eq("candidate_id", candidateId)
        .order("created_at", { ascending: false })
        .limit(50)
      if (error) throw error
      return (
        (data ?? []) as unknown as (Omit<CompanyApplicationRow, "posting_title"> & {
          job_postings: { title: string } | null
        })[]
      ).map(({ job_postings: jp, ...row }) => ({ ...row, posting_title: jp?.title ?? "" }))
    },

    async invites(companyId, candidateId) {
      const { data, error } = await db
        .from("candidate_invites")
        .select("posting_id, created_at, job_postings(title)")
        .eq("company_id", companyId)
        .eq("candidate_id", candidateId)
        .order("created_at", { ascending: false })
        .limit(50)
      if (error) throw error
      return (
        (data ?? []) as unknown as {
          posting_id: string
          created_at: string
          job_postings: { title: string } | null
        }[]
      ).map((r) => ({
        posting_id: r.posting_id,
        posting_title: r.job_postings?.title ?? "",
        created_at: r.created_at,
      }))
    },

    async invite(recruiterId, candidateId, postingId, limit) {
      const { data, error } = await db.rpc("candidate_invite", {
        p_recruiter: recruiterId,
        p_candidate: candidateId,
        p_posting: postingId,
        p_limit: limit,
      })
      if (error) throw asError(error)
      return String(data)
    },

    async shortlists(recruiterId) {
      const { data, error } = await db.rpc("shortlist_summaries", { p_recruiter: recruiterId })
      if (error) throw error
      return (data ?? []) as ShortlistSummaryRow[]
    },

    async shortlistsWith(companyId, candidateId) {
      const { data, error } = await db
        .from("shortlist_candidates")
        .select("shortlist_id, shortlists!inner(company_id)")
        .eq("candidate_id", candidateId)
        .eq("shortlists.company_id", companyId)
      if (error) throw error
      return ((data ?? []) as { shortlist_id: string }[]).map((r) => r.shortlist_id)
    },

    shortlist,

    async createShortlist(recruiterId, name, max) {
      const { data, error } = await db.rpc("shortlist_create", {
        p_recruiter: recruiterId,
        p_name: name,
        p_max: max,
      })
      if (error) throw asError(error)
      const { data: row, error: readError } = await db
        .from("shortlists")
        .select(SHORTLIST_COLUMNS)
        .eq("id", String(data))
        .single()
      if (readError) throw readError
      return row as ShortlistRow
    },

    async deleteShortlist(companyId, id) {
      const { data, error } = await db
        .from("shortlists")
        .delete()
        .eq("id", id)
        .eq("company_id", companyId)
        .select("id")
      if (error) throw error
      return (data ?? []).length > 0
    },

    async entries(id, recruiterId) {
      const { data, error } = await db.rpc("shortlist_page", {
        p_shortlist: id,
        p_recruiter: recruiterId,
      })
      if (error) throw error
      return (data ?? []) as ShortlistEntryRow[]
    },

    async add(id, candidateId, recruiterId, max) {
      const { data, error } = await db.rpc("shortlist_add", {
        p_shortlist: id,
        p_candidate: candidateId,
        p_recruiter: recruiterId,
        p_max: max,
      })
      if (error) throw error
      return data as AddResult
    },

    async remove(companyId, id, candidateId) {
      if (!(await shortlist(companyId, id))) return false
      const { data, error } = await db
        .from("shortlist_candidates")
        .delete()
        .eq("shortlist_id", id)
        .eq("candidate_id", candidateId)
        .select("candidate_id")
      if (error) throw error
      if (!(data ?? []).length) return false
      const { error: touchError } = await db
        .from("shortlists")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", id)
      if (touchError) throw touchError
      return true
    },
  }
}

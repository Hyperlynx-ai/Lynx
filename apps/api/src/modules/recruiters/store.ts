import type { SupabaseClient } from "@supabase/supabase-js"

import type { CompanyRole, CompanyStatus } from "../../shared/recruiter.js"

/** One row of public.companies (see supabase/migrations/*_companies.sql). */
export type CompanyRow = {
  id: string
  name: string
  website: string
  website_domain: string
  email_domain: string
  domain_matches: boolean
  country: string | null
  about: string | null
  logo_path: string | null
  status: CompanyStatus
  is_affiliated: boolean
  review_note: string | null
  reviewed_at: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export type MembershipRow = { company_id: string; company_role: CompanyRole }

export type MemberRow = {
  user_id: string
  company_role: CompanyRole
  created_at: string
  full_name: string | null
  email: string | null
}

export type InviteRow = {
  id: string
  company_id: string
  email: string
  created_at: string
  expires_at: string
  accepted_at: string | null
}

/** A company in the admin approval queue, with who created it. */
export type QueueRow = CompanyRow & {
  members: number
  creator: { full_name: string | null; email: string | null; provider: string | null } | null
}

export type CompanyFields = {
  name: string
  website: string
  website_domain: string
  domain_matches: boolean
  country: string | null
  about: string | null
}

/** Refusals from the database functions, by their message. */
export class CompanyError extends Error {
  constructor(
    readonly reason: "already_member" | "domain_taken" | "invite_invalid" | "invite_other_email"
  ) {
    super(reason)
  }
}

/**
 * Companies, recruiters and invites (chunk 4.1). Uses the service role:
 * recruiters can't write these tables themselves, so every route checks the
 * caller's membership and company role before calling this (ADR 0012).
 */
export interface RecruiterStore {
  membership(userId: string): Promise<MembershipRow | null>
  company(companyId: string): Promise<CompanyRow | null>
  /** The company using this email domain, with how many recruiters it has. */
  companyByEmailDomain(
    domain: string
  ): Promise<{ id: string; name: string; members: number } | null>
  isFreeEmail(email: string): Promise<boolean>
  /** Throws CompanyError("already_member" | "domain_taken"). Returns the company id. */
  createCompany(userId: string, emailDomain: string, fields: CompanyFields): Promise<string>
  /** `resubmit` sends a rejected company back to the review queue. */
  updateCompany(companyId: string, fields: CompanyFields, resubmit?: boolean): Promise<CompanyRow>
  members(companyId: string): Promise<MemberRow[]>
  setMemberRole(companyId: string, userId: string, role: CompanyRole): Promise<boolean>
  removeMember(companyId: string, userId: string): Promise<boolean>
  openInvites(companyId: string): Promise<InviteRow[]>
  /** Replaces any open invite for the same address. */
  createInvite(
    companyId: string,
    email: string,
    tokenHash: string,
    invitedBy: string
  ): Promise<InviteRow>
  revokeInvite(companyId: string, inviteId: string): Promise<boolean>
  inviteByHash(tokenHash: string): Promise<(InviteRow & { company_name: string }) | null>
  /** Throws CompanyError("invite_invalid" | "invite_other_email" | "already_member"). */
  acceptInvite(userId: string, email: string, tokenHash: string): Promise<string>
  /** Admin queue. */
  queue(status: CompanyStatus): Promise<QueueRow[]>
  statusCounts(): Promise<Record<CompanyStatus, number>>
  review(
    companyId: string,
    decision: "approve" | "reject",
    note: string | null,
    adminId: string
  ): Promise<CompanyRow | null>
  setLogo(companyId: string, path: string | null): Promise<void>
  /** A one-time token to upload a logo straight to Storage at `path`. */
  logoUpload(path: string): Promise<{ token: string }>
  logoExists(path: string): Promise<boolean>
  removeLogoFile(path: string): Promise<void>
  logoUrl(path: string): string
}

/** Public bucket for company logos (supabase/migrations/*_storage_buckets.sql). */
export const LOGO_BUCKET = "company-logos"

const COMPANY_COLUMNS =
  "id, name, website, website_domain, email_domain, domain_matches, country, about, logo_path," +
  " status, is_affiliated, review_note, reviewed_at, created_by, created_at, updated_at"

const REASONS = ["already_member", "domain_taken", "invite_invalid", "invite_other_email"] as const

/** Maps a database refusal to a CompanyError; rethrows anything else. */
function refusal(error: { message?: string; code?: string }): never {
  const reason = REASONS.find((r) => error.message === r)
  if (reason) throw new CompanyError(reason)
  // Two recruiters creating the same company at once: the unique email domain wins.
  if (error.code === "23505") throw new CompanyError("domain_taken")
  throw error
}

export function createSupabaseRecruiterStore(db: SupabaseClient): RecruiterStore {
  async function people(ids: string[]) {
    const names = new Map<string, string | null>()
    if (ids.length) {
      const { data, error } = await db.from("profiles").select("id, full_name").in("id", ids)
      if (error) throw error
      for (const p of data ?? []) names.set(String(p.id), (p.full_name as string | null) ?? null)
    }
    const users = await Promise.all(
      ids.map(async (id) => {
        const { data, error } = await db.auth.admin.getUserById(id)
        if (error) return null
        return data.user
      })
    )
    return new Map(
      ids.map((id, i) => [
        id,
        {
          full_name: names.get(id) ?? null,
          email: users[i]?.email ?? null,
          provider: (users[i]?.app_metadata?.provider as string | undefined) ?? null,
        },
      ])
    )
  }

  return {
    async membership(userId) {
      const { data, error } = await db
        .from("company_members")
        .select("company_id, company_role")
        .eq("user_id", userId)
        .maybeSingle()
      if (error) throw error
      return (data as MembershipRow | null) ?? null
    },
    async company(companyId) {
      const { data, error } = await db
        .from("companies")
        .select(COMPANY_COLUMNS)
        .eq("id", companyId)
        .maybeSingle()
      if (error) throw error
      return (data as unknown as CompanyRow | null) ?? null
    },
    async companyByEmailDomain(domain) {
      const { data, error } = await db
        .from("companies")
        .select("id, name, company_members(count)")
        .eq("email_domain", domain)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      const count = (data.company_members as { count: number }[] | null)?.[0]?.count ?? 0
      return { id: String(data.id), name: String(data.name), members: count }
    },
    async isFreeEmail(email) {
      const { data, error } = await db.rpc("is_free_email", { email })
      if (error) throw error
      return data !== false
    },
    async createCompany(userId, emailDomain, f) {
      const { data, error } = await db.rpc("company_create", {
        p_user: userId,
        p_name: f.name,
        p_website: f.website,
        p_website_domain: f.website_domain,
        p_email_domain: emailDomain,
        p_domain_matches: f.domain_matches,
        p_country: f.country,
        p_about: f.about,
      })
      if (error) refusal(error)
      return String(data)
    },
    async updateCompany(companyId, f, resubmit = false) {
      const { data, error } = await db
        .from("companies")
        .update(resubmit ? { ...f, status: "pending", review_note: null } : f)
        .eq("id", companyId)
        .select(COMPANY_COLUMNS)
        .single()
      if (error) throw error
      return data as unknown as CompanyRow
    },
    async members(companyId) {
      const { data, error } = await db
        .from("company_members")
        .select("user_id, company_role, created_at")
        .eq("company_id", companyId)
        .order("created_at")
      if (error) throw error
      const rows = (data ?? []) as Omit<MemberRow, "full_name" | "email">[]
      const who = await people(rows.map((r) => r.user_id))
      return rows.map((r) => ({
        ...r,
        full_name: who.get(r.user_id)?.full_name ?? null,
        email: who.get(r.user_id)?.email ?? null,
      }))
    },
    async setMemberRole(companyId, userId, role) {
      const { data, error } = await db
        .from("company_members")
        .update({ company_role: role })
        .eq("company_id", companyId)
        .eq("user_id", userId)
        .select("user_id")
      if (error) throw error
      return (data ?? []).length > 0
    },
    async removeMember(companyId, userId) {
      const { data, error } = await db
        .from("company_members")
        .delete()
        .eq("company_id", companyId)
        .eq("user_id", userId)
        .select("user_id")
      if (error) throw error
      return (data ?? []).length > 0
    },
    async openInvites(companyId) {
      const { data, error } = await db
        .from("company_invites")
        .select("id, company_id, email, created_at, expires_at, accepted_at")
        .eq("company_id", companyId)
        .is("accepted_at", null)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
      if (error) throw error
      return (data ?? []) as InviteRow[]
    },
    async createInvite(companyId, email, tokenHash, invitedBy) {
      const { error: clearError } = await db
        .from("company_invites")
        .delete()
        .eq("company_id", companyId)
        .eq("email", email)
        .is("accepted_at", null)
      if (clearError) throw clearError
      const { data, error } = await db
        .from("company_invites")
        .insert({ company_id: companyId, email, token_hash: tokenHash, invited_by: invitedBy })
        .select("id, company_id, email, created_at, expires_at, accepted_at")
        .single()
      if (error) throw error
      return data as InviteRow
    },
    async revokeInvite(companyId, inviteId) {
      const { data, error } = await db
        .from("company_invites")
        .delete()
        .eq("company_id", companyId)
        .eq("id", inviteId)
        .is("accepted_at", null)
        .select("id")
      if (error) throw error
      return (data ?? []).length > 0
    },
    async inviteByHash(tokenHash) {
      const { data, error } = await db
        .from("company_invites")
        .select("id, company_id, email, created_at, expires_at, accepted_at, companies(name)")
        .eq("token_hash", tokenHash)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      const { companies, ...invite } = data as unknown as InviteRow & {
        companies: { name: string } | null
      }
      return { ...invite, company_name: companies?.name ?? "" }
    },
    async acceptInvite(userId, email, tokenHash) {
      const { data, error } = await db.rpc("company_invite_accept", {
        p_user: userId,
        p_email: email,
        p_token_hash: tokenHash,
      })
      if (error) refusal(error)
      return String(data)
    },
    async queue(status) {
      const { data, error } = await db
        .from("companies")
        .select(`${COMPANY_COLUMNS}, company_members(count)`)
        .eq("status", status)
        .order("created_at", { ascending: status === "pending" })
        .limit(200)
      if (error) throw error
      const rows = (data ?? []) as unknown as (CompanyRow & {
        company_members: { count: number }[] | null
      })[]
      const creators = await people([
        ...new Set(rows.map((r) => r.created_by).filter((id): id is string => Boolean(id))),
      ])
      return rows.map(({ company_members, ...row }) => ({
        ...row,
        members: company_members?.[0]?.count ?? 0,
        creator: row.created_by ? (creators.get(row.created_by) ?? null) : null,
      }))
    },
    async statusCounts() {
      const counts = { pending: 0, approved: 0, rejected: 0 }
      await Promise.all(
        (Object.keys(counts) as CompanyStatus[]).map(async (status) => {
          const { count, error } = await db
            .from("companies")
            .select("id", { count: "exact", head: true })
            .eq("status", status)
          if (error) throw error
          counts[status] = count ?? 0
        })
      )
      return counts
    },
    async review(companyId, decision, note, adminId) {
      const approved = decision === "approve"
      const { data, error } = await db
        .from("companies")
        .update({
          status: approved ? "approved" : "rejected",
          is_affiliated: approved,
          review_note: approved ? null : note,
          reviewed_at: new Date().toISOString(),
          reviewed_by: adminId,
        })
        .eq("id", companyId)
        .select(COMPANY_COLUMNS)
        .maybeSingle()
      if (error) throw error
      return (data as unknown as CompanyRow | null) ?? null
    },
    async setLogo(companyId, path) {
      const { error } = await db.from("companies").update({ logo_path: path }).eq("id", companyId)
      if (error) throw error
    },
    async logoUpload(path) {
      const { data, error } = await db.storage.from(LOGO_BUCKET).createSignedUploadUrl(path)
      if (error) throw error
      return { token: data.token }
    },
    async logoExists(path) {
      const slash = path.lastIndexOf("/")
      const { data, error } = await db.storage
        .from(LOGO_BUCKET)
        .list(path.slice(0, slash), { search: path.slice(slash + 1), limit: 1 })
      if (error) throw error
      return (data ?? []).some((f) => f.name === path.slice(slash + 1))
    },
    async removeLogoFile(path) {
      const { error } = await db.storage.from(LOGO_BUCKET).remove([path])
      if (error) throw error
    },
    logoUrl(path) {
      return db.storage.from(LOGO_BUCKET).getPublicUrl(path).data.publicUrl
    },
  }
}

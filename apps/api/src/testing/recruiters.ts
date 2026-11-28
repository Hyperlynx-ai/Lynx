/**
 * In-memory recruiter companies for API tests. Mirrors the database
 * functions in supabase/migrations/*_companies.sql (one company per email
 * domain and per person, take-over of empty companies, invite rules, a
 * company always keeps an admin). Never imported by app code.
 */
import type { CompanyRole, CompanyStatus } from "../shared/recruiter.js"
import {
  CompanyError,
  type CompanyRow,
  type InviteRow,
  type MembershipRow,
  type RecruiterStore,
} from "../modules/recruiters/store.js"

type Person = { full_name: string | null; email: string | null; provider?: string | null }

export function memoryRecruiters(people: Record<string, Person> = {}) {
  const companies = new Map<string, CompanyRow>()
  const members = new Map<string, MembershipRow & { created_at: string }>()
  const invites: (InviteRow & { token_hash: string })[] = []
  const logos = new Set<string>()
  let n = 0
  const uuid = () => `00000000-0000-4000-a000-${String(++n).padStart(12, "0")}`
  const now = () => new Date(Date.UTC(2026, 10, 29, 0, 0, n++)).toISOString()
  const count = (companyId: string) =>
    [...members.values()].filter((m) => m.company_id === companyId).length

  function keepAdmin(companyId: string) {
    const mine = [...members.entries()]
      .filter(([, m]) => m.company_id === companyId)
      .sort((a, b) => a[1].created_at.localeCompare(b[1].created_at))
    if (mine.length && !mine.some(([, m]) => m.company_role === "admin")) {
      mine[0]![1].company_role = "admin"
    }
  }

  const store: RecruiterStore = {
    async membership(userId) {
      const m = members.get(userId)
      return m ? { company_id: m.company_id, company_role: m.company_role } : null
    },
    async company(id) {
      return companies.get(id) ?? null
    },
    async companyByEmailDomain(domain) {
      const c = [...companies.values()].find((x) => x.email_domain === domain)
      return c ? { id: c.id, name: c.name, members: count(c.id) } : null
    },
    async isFreeEmail(email) {
      return /@(gmail|yahoo|outlook)\.com$/i.test(email)
    },
    async createCompany(userId, emailDomain, f) {
      if (members.has(userId)) throw new CompanyError("already_member")
      let company = [...companies.values()].find((c) => c.email_domain === emailDomain)
      if (company && count(company.id) > 0) throw new CompanyError("domain_taken")
      if (company) {
        Object.assign(company, f, {
          status: "pending",
          is_affiliated: false,
          review_note: null,
          reviewed_at: null,
          created_by: userId,
        })
      } else {
        company = {
          ...f,
          id: uuid(),
          email_domain: emailDomain,
          logo_path: null,
          status: "pending",
          is_affiliated: false,
          review_note: null,
          reviewed_at: null,
          created_by: userId,
          created_at: now(),
          updated_at: now(),
        }
        companies.set(company.id, company)
      }
      members.set(userId, { company_id: company.id, company_role: "admin", created_at: now() })
      return company.id
    },
    async updateCompany(id, f, resubmit = false) {
      const c = companies.get(id)!
      Object.assign(c, f, { updated_at: now() })
      if (resubmit) Object.assign(c, { status: "pending", review_note: null })
      return c
    },
    async members(companyId) {
      return [...members.entries()]
        .filter(([, m]) => m.company_id === companyId)
        .sort((a, b) => a[1].created_at.localeCompare(b[1].created_at))
        .map(([user_id, m]) => ({
          user_id,
          company_role: m.company_role,
          created_at: m.created_at,
          full_name: people[user_id]?.full_name ?? null,
          email: people[user_id]?.email ?? null,
        }))
    },
    async setMemberRole(companyId, userId, role: CompanyRole) {
      const m = members.get(userId)
      if (!m || m.company_id !== companyId) return false
      m.company_role = role
      keepAdmin(companyId)
      return true
    },
    async removeMember(companyId, userId) {
      const m = members.get(userId)
      if (!m || m.company_id !== companyId) return false
      members.delete(userId)
      keepAdmin(companyId)
      return true
    },
    async openInvites(companyId) {
      return invites.filter(
        (i) =>
          i.company_id === companyId && !i.accepted_at && i.expires_at > new Date().toISOString()
      )
    },
    async createInvite(companyId, email, tokenHash) {
      for (let i = invites.length - 1; i >= 0; i--) {
        const x = invites[i]!
        if (x.company_id === companyId && x.email === email && !x.accepted_at) invites.splice(i, 1)
      }
      const row = {
        id: uuid(),
        company_id: companyId,
        email,
        token_hash: tokenHash,
        created_at: now(),
        expires_at: new Date(Date.now() + 14 * 86_400_000).toISOString(),
        accepted_at: null,
      }
      invites.push(row)
      return row
    },
    async revokeInvite(companyId, inviteId) {
      const i = invites.findIndex(
        (x) => x.id === inviteId && x.company_id === companyId && !x.accepted_at
      )
      if (i < 0) return false
      invites.splice(i, 1)
      return true
    },
    async inviteByHash(tokenHash) {
      const invite = invites.find((x) => x.token_hash === tokenHash)
      return invite
        ? { ...invite, company_name: companies.get(invite.company_id)?.name ?? "" }
        : null
    },
    async acceptInvite(userId, email, tokenHash) {
      const invite = invites.find((x) => x.token_hash === tokenHash)
      if (!invite || invite.accepted_at || invite.expires_at < new Date().toISOString()) {
        throw new CompanyError("invite_invalid")
      }
      if (invite.email !== email.toLowerCase()) throw new CompanyError("invite_other_email")
      if (members.has(userId)) throw new CompanyError("already_member")
      members.set(userId, {
        company_id: invite.company_id,
        company_role: "member",
        created_at: now(),
      })
      invite.accepted_at = now()
      return invite.company_id
    },
    async queue(status: CompanyStatus) {
      return [...companies.values()]
        .filter((c) => c.status === status)
        .map((c) => ({
          ...c,
          members: count(c.id),
          creator: c.created_by
            ? {
                full_name: people[c.created_by]?.full_name ?? null,
                email: people[c.created_by]?.email ?? null,
                provider: people[c.created_by]?.provider ?? "email",
              }
            : null,
        }))
    },
    async statusCounts() {
      const counts = { pending: 0, approved: 0, rejected: 0 }
      for (const c of companies.values()) counts[c.status]++
      return counts
    },
    async review(companyId, decision, note) {
      const c = companies.get(companyId)
      if (!c) return null
      const approved = decision === "approve"
      Object.assign(c, {
        status: approved ? "approved" : "rejected",
        is_affiliated: approved,
        review_note: approved ? null : note,
        reviewed_at: now(),
      })
      return c
    },
    async setLogo(companyId, path) {
      companies.get(companyId)!.logo_path = path
    },
    async logoUpload(path) {
      logos.add(path)
      return { token: "upload-token" }
    },
    async logoExists(path) {
      return logos.has(path)
    },
    async removeLogoFile(path) {
      logos.delete(path)
    },
    logoUrl(path) {
      return `https://project.supabase.test/storage/v1/object/public/company-logos/${path}`
    },
  }
  return { store, companies, members, invites, logos }
}

/**
 * In-memory full profiles, shortlists and invitations for API tests. The
 * database's rules (the 24-hour view window, the locks, what's findable) are
 * covered by pgTAP; this keeps the same answers for the routes to act on.
 * Never imported by app code.
 */
import {
  ProfileError,
  type CandidateProfileStore,
  type InviteRow,
  type ProfileRow,
  type ShortlistRow,
} from "../modules/candidate-profiles/store.js"

export type PoolPerson = Omit<ProfileRow, "email" | "phone" | "phone_is_whatsapp"> & {
  candidate_id: string
  short_name: string
  email: string
  phone: string | null
  verified: boolean
  score: number | null
}

export function poolPerson(n: number, fields: Partial<PoolPerson> = {}): PoolPerson {
  return {
    candidate_id: `c0000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    full_name: `Person Number${n}`,
    short_name: `Person N.`,
    email: `person${n}@example.test`,
    phone: "+971 50 000 0000",
    show_contact: false,
    current_location: "Dubai",
    target_roles: ["Frontend Developer"],
    experience_level: "mid",
    education_level: "bachelor",
    countries: ["AE"],
    visa_status: "citizen",
    pathways: ["job"],
    headline: "Frontend developer",
    skills: ["react", "typescript"],
    languages: ["English"],
    years_experience: 4.5,
    cv: { label: null, version: 1, file_name: "cv.pdf", data: { basics: { name: "Person" } } },
    verified: false,
    score: null,
    ...fields,
  }
}

type Posting = { id: string; company_id: string; title: string; open: boolean }

export function memoryProfiles(options: {
  people: PoolPerson[]
  /** The recruiter's approved company, or null. */
  companyOf: (recruiterId: string) => string | null
  postings: () => Posting[]
}) {
  const people = new Map(options.people.map((p) => [p.candidate_id, p]))
  const views: {
    recruiter_id: string
    candidate_id: string
    search_id: string | null
    counted: boolean
    at: number
  }[] = []
  /** companyId:candidateId:postingId:title for applications. */
  const applications: {
    company_id: string
    candidate_id: string
    posting_id: string
    title: string
  }[] = []
  const invites: (InviteRow & {
    company_id: string
    candidate_id: string
    recruiter_id: string
  })[] = []
  const shortlists = new Map<string, ShortlistRow & { company_id: string }>()
  const entries = new Map<string, { candidate_id: string; added_at: string }[]>()
  let n = 0
  const uuid = () => `5170a000-0000-4000-8000-${String(++n).padStart(12, "0")}`
  const now = () => new Date(Date.UTC(2026, 11, 9, 0, 0, n++)).toISOString()
  const DAY = 24 * 60 * 60 * 1000

  const quota = (recruiterId: string) => {
    const counted = views.filter(
      (v) => v.recruiter_id === recruiterId && v.counted && v.at > Date.now() - DAY
    )
    const oldest = counted.length ? Math.min(...counted.map((v) => v.at)) : null
    return {
      used: counted.length,
      next_free_at: oldest === null ? null : new Date(oldest + DAY).toISOString(),
    }
  }
  const companyOrThrow = (recruiterId: string) => {
    const company = options.companyOf(recruiterId)
    if (!company) throw new Error("company_not_approved")
    return company
  }
  const own = (companyId: string, id: string) => {
    const row = shortlists.get(id)
    return row && row.company_id === companyId ? row : null
  }

  const store: CandidateProfileStore = {
    async quota(recruiterId) {
      return quota(recruiterId)
    },
    async open(recruiterId, candidateId, searchId, limit) {
      const company = companyOrThrow(recruiterId)
      if (!people.has(candidateId) || candidateId === recruiterId) return null
      const applicant = applications.some(
        (a) => a.company_id === company && a.candidate_id === candidateId
      )
      const seen = views.some(
        (v) =>
          v.recruiter_id === recruiterId &&
          v.candidate_id === candidateId &&
          v.counted &&
          v.at > Date.now() - DAY
      )
      const counted = !applicant && !seen
      if (counted && quota(recruiterId).used >= limit) {
        return { allowed: false, applicant, counted: false, ...quota(recruiterId) }
      }
      views.push({
        recruiter_id: recruiterId,
        candidate_id: candidateId,
        search_id: searchId,
        counted,
        at: Date.now(),
      })
      return { allowed: true, applicant, counted, ...quota(recruiterId) }
    },
    async profile(candidateId, applicant) {
      const p = people.get(candidateId)
      if (!p) return null
      const withContact = applicant || p.show_contact
      return {
        full_name: p.full_name,
        email: withContact ? p.email : null,
        phone: withContact ? p.phone : null,
        phone_is_whatsapp: false,
        show_contact: p.show_contact,
        current_location: p.current_location,
        target_roles: p.target_roles,
        experience_level: p.experience_level,
        education_level: p.education_level,
        countries: p.countries,
        visa_status: p.visa_status,
        pathways: p.pathways,
        headline: p.headline,
        skills: p.skills,
        languages: p.languages,
        years_experience: p.years_experience,
        cv: p.cv,
      }
    },
    async applications(companyId, candidateId) {
      return applications
        .filter((a) => a.company_id === companyId && a.candidate_id === candidateId)
        .map((a, i) => ({
          id: `a${i}`,
          posting_id: a.posting_id,
          posting_title: a.title,
          stage: "new",
          withdrawn_at: null,
          created_at: now(),
        }))
    },
    async invites(companyId, candidateId) {
      return invites
        .filter((i) => i.company_id === companyId && i.candidate_id === candidateId)
        .map(({ posting_id, posting_title, created_at }) => ({
          posting_id,
          posting_title,
          created_at,
        }))
    },
    async invite(recruiterId, candidateId, postingId, limit) {
      const company = companyOrThrow(recruiterId)
      if (!people.has(candidateId)) throw new ProfileError("not_found")
      const posting = options
        .postings()
        .find((p) => p.id === postingId && p.company_id === company && p.open)
      if (!posting) throw new ProfileError("job_not_open")
      if (applications.some((a) => a.posting_id === postingId && a.candidate_id === candidateId)) {
        throw new ProfileError("already_applied")
      }
      if (invites.some((i) => i.posting_id === postingId && i.candidate_id === candidateId)) {
        throw new ProfileError("already_invited")
      }
      if (invites.filter((i) => i.recruiter_id === recruiterId).length >= limit) {
        throw new ProfileError("invite_limit")
      }
      invites.push({
        posting_id: postingId,
        posting_title: posting.title,
        created_at: now(),
        company_id: company,
        candidate_id: candidateId,
        recruiter_id: recruiterId,
      })
      return uuid()
    },
    async shortlists(recruiterId) {
      const company = options.companyOf(recruiterId)
      return [...shortlists.values()]
        .filter((s) => s.company_id === company)
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .map((s) => ({
          id: s.id,
          name: s.name,
          candidates: (entries.get(s.id) ?? []).filter((e) => people.has(e.candidate_id)).length,
          updated_at: s.updated_at,
        }))
    },
    async shortlistsWith(companyId, candidateId) {
      return [...shortlists.values()]
        .filter(
          (s) =>
            s.company_id === companyId &&
            (entries.get(s.id) ?? []).some((e) => e.candidate_id === candidateId)
        )
        .map((s) => s.id)
    },
    async shortlist(companyId, id) {
      const row = own(companyId, id)
      return row
        ? { id: row.id, name: row.name, created_at: row.created_at, updated_at: row.updated_at }
        : null
    },
    async createShortlist(recruiterId, name, max) {
      const company = companyOrThrow(recruiterId)
      if ([...shortlists.values()].filter((s) => s.company_id === company).length >= max) {
        throw new ProfileError("shortlist_limit")
      }
      const at = now()
      const row = {
        id: uuid(),
        company_id: company,
        name: name.trim(),
        created_at: at,
        updated_at: at,
      }
      shortlists.set(row.id, row)
      entries.set(row.id, [])
      return { id: row.id, name: row.name, created_at: at, updated_at: at }
    },
    async deleteShortlist(companyId, id) {
      if (!own(companyId, id)) return false
      shortlists.delete(id)
      entries.delete(id)
      return true
    },
    async entries(id, recruiterId) {
      const row = own(options.companyOf(recruiterId) ?? "", id)
      if (!row) return []
      return (entries.get(id) ?? [])
        .filter((e) => people.has(e.candidate_id))
        .map((e) => {
          const p = people.get(e.candidate_id)!
          return {
            candidate_id: p.candidate_id,
            added_at: e.added_at,
            short_name: p.short_name,
            headline: p.headline,
            target_roles: p.target_roles,
            experience_level: p.experience_level,
            years_experience: p.years_experience,
            current_location: p.current_location,
            countries: p.countries,
            skills: p.skills,
            verified: p.verified,
            score: p.score,
          }
        })
        .reverse()
    },
    async add(id, candidateId, recruiterId, max) {
      const row = own(companyOrThrow(recruiterId), id)
      if (!row || !people.has(candidateId)) return "not_found"
      const list = entries.get(id)!
      if (list.some((e) => e.candidate_id === candidateId)) return "exists"
      if (list.length >= max) return "full"
      list.push({ candidate_id: candidateId, added_at: now() })
      row.updated_at = now()
      return "added"
    },
    async remove(companyId, id, candidateId) {
      const row = own(companyId, id)
      if (!row) return false
      const list = entries.get(id)!
      const i = list.findIndex((e) => e.candidate_id === candidateId)
      if (i < 0) return false
      list.splice(i, 1)
      row.updated_at = now()
      return true
    },
  }
  return { store, people, views, applications, invites, shortlists, entries }
}

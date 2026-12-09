import type { paths } from "@lynx/types/api"

import { apiFetchAsUser } from "@/lib/api/server"

type Ok<P extends keyof paths> = paths[P] extends {
  get: { responses: { 200: { content: { "application/json": infer T } } } }
}
  ? T
  : never

export type CandidateProfile = Ok<"/recruiter/candidates/{id}">["profile"]
export type ViewQuota = Ok<"/recruiter/candidates/views">["quota"]
export type ShortlistSummary = Ok<"/recruiter/shortlists">["shortlists"][number]
export type Shortlist = Ok<"/recruiter/shortlists/{id}">["shortlist"]
export type ShortlistCandidate = Shortlist["candidates"][number]

/**
 * Opens a candidate's full profile (6.3). Every opening is logged and may
 * use one of the recruiter's 50 daily views, so only the profile page calls
 * this. 429 carries the quota ("view_limit").
 */
export async function getProfile(id: string, searchId?: string) {
  const query = searchId ? `?${new URLSearchParams({ search: searchId })}` : ""
  const res = await apiFetchAsUser(`/recruiter/candidates/${encodeURIComponent(id)}${query}`)
  const body = (await res.json().catch(() => null)) as {
    profile?: CandidateProfile
    quota?: ViewQuota
    error?: string
  } | null
  return {
    profile: res.ok ? (body?.profile ?? null) : null,
    quota: body?.profile?.quota ?? body?.quota ?? null,
    status: res.status,
  }
}

/** How many full profiles the recruiter opened in the last 24 hours. */
export async function getViewQuota(): Promise<ViewQuota | null> {
  const res = await apiFetchAsUser("/recruiter/candidates/views")
  if (!res.ok) return null
  return ((await res.json()) as { quota: ViewQuota }).quota
}

/** The company's shortlists (empty when the company isn't approved). */
export async function getShortlists() {
  const res = await apiFetchAsUser("/recruiter/shortlists")
  const body = res.ok ? ((await res.json()) as { shortlists: ShortlistSummary[] }) : null
  return { shortlists: body?.shortlists ?? null, status: res.status }
}

/** One shortlist with its candidates (first name and initial). */
export async function getShortlist(id: string) {
  const res = await apiFetchAsUser(`/recruiter/shortlists/${encodeURIComponent(id)}`)
  const body = res.ok ? ((await res.json()) as { shortlist: Shortlist }) : null
  return { shortlist: body?.shortlist ?? null, status: res.status }
}

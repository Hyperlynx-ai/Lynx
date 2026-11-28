import { redirect } from "next/navigation"

import type { paths } from "@lynx/types/api"

import { apiFetchAsUser } from "@/lib/api/server"

type Json<P extends keyof paths, M extends keyof paths[P]> = paths[P][M] extends {
  responses: { 200: { content: { "application/json": infer T } } }
}
  ? T
  : never

export type RecruiterMe = Json<"/recruiter/me", "get">
export type CompanyDetails = Json<"/recruiter/company", "get">
export type Company = CompanyDetails["company"]
export type CompanyMember = CompanyDetails["members"][number]
export type CompanyInvite = CompanyDetails["invites"][number]

/** The recruiter's company and status, or null if the API failed. */
export async function getRecruiterMe(): Promise<RecruiterMe | null> {
  const res = await apiFetchAsUser("/recruiter/me")
  return res.ok ? ((await res.json()) as RecruiterMe) : null
}

/**
 * For recruiter pages that need a company: sends recruiters without one to
 * onboarding. Returns null if the API failed (the page shows an error).
 */
export async function requireCompany(): Promise<RecruiterMe | null> {
  const me = await getRecruiterMe()
  if (me && !me.company) redirect("/recruiter/onboarding")
  return me
}

/** The company with colleagues and (for company admins) open invites. */
export async function getCompanyDetails(): Promise<CompanyDetails | null> {
  const res = await apiFetchAsUser("/recruiter/company")
  if (res.status === 404) redirect("/recruiter/onboarding")
  return res.ok ? ((await res.json()) as CompanyDetails) : null
}

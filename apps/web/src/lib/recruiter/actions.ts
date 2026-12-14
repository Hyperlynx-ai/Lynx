"use server"

import { revalidatePath } from "next/cache"

import type { CompanyInput } from "@lynx/shared/recruiter"

import { apiFetchAsUser } from "@/lib/api/server"

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string }

async function call<T = undefined>(
  path: string,
  method: string,
  body?: unknown
): Promise<ActionResult<T>> {
  const res = await apiFetchAsUser(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  revalidatePath("/recruiter", "layout")
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (res.ok) return { ok: true, data: data as T }
  return { ok: false, error: data?.error ?? `http_${res.status}` }
}

/** Create the recruiter's company (it waits for review). */
export async function createCompany(input: CompanyInput) {
  return call("/recruiter/company", "POST", input)
}

/** Edit the company (company admins). */
export async function updateCompany(input: CompanyInput) {
  return call("/recruiter/company", "PATCH", input)
}

/** Invite a colleague; the token comes back once. `emailed` false: send them the link yourself. */
export async function createInvite(email: string) {
  return call<{
    token: string
    emailed: boolean
    invite: { id: string; email: string; expiresAt: string }
  }>("/recruiter/company/invites", "POST", { email })
}

export async function revokeInvite(inviteId: string) {
  return call(`/recruiter/company/invites/${encodeURIComponent(inviteId)}`, "DELETE")
}

export async function setMemberRole(userId: string, role: "admin" | "member") {
  return call(`/recruiter/company/members/${encodeURIComponent(userId)}`, "PATCH", { role })
}

/** Remove a colleague, or leave the company (your own id). */
export async function removeMember(userId: string) {
  return call(`/recruiter/company/members/${encodeURIComponent(userId)}`, "DELETE")
}

/** Join a company with an invite link's token. */
export async function acceptInvite(token: string) {
  return call("/recruiter/invites/accept", "POST", { token })
}

/** Start a logo upload: returns where the browser sends the file. */
export async function startLogoUpload(contentType: string) {
  return call<{ bucket: string; path: string; token: string }>("/recruiter/company/logo", "POST", {
    contentType,
  })
}

/** Use the uploaded logo (or remove it with null). */
export async function setLogo(path: string | null) {
  return call("/recruiter/company/logo", "PUT", { path })
}

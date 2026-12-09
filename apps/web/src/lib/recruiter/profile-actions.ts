"use server"

import { revalidatePath } from "next/cache"

import { apiFetchAsUser } from "@/lib/api/server"

export type ProfileActionResult<T = unknown> = { ok: true; data: T } | { ok: false; error: string }

const UUID = /^[0-9a-f-]{36}$/i
const bad = { ok: false, error: "invalid_input" } as const

async function call<T>(
  path: string,
  method: string,
  body?: unknown
): Promise<ProfileActionResult<T>> {
  const res = await apiFetchAsUser(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  // The profile and search pages keep their own state; the shortlist pages re-read.
  if (path.startsWith("/recruiter/shortlists")) revalidatePath("/recruiter/shortlists", "layout")
  if (res.ok) return { ok: true, data: data as T }
  return { ok: false, error: data?.error ?? `http_${res.status}` }
}

/** Invite a candidate to apply for one of the company's open jobs. */
export async function inviteToApply(candidateId: string, postingId: string) {
  if (!UUID.test(candidateId) || !UUID.test(postingId)) return bad
  return call<{ id: string }>(`/recruiter/candidates/${candidateId}/invites`, "POST", {
    postingId,
  })
}

/** Create a shortlist, optionally with a first candidate. */
export async function createShortlist(name: string, candidateId?: string) {
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > 80 || (candidateId && !UUID.test(candidateId))) return bad
  return call<{ shortlist: { id: string; name: string } }>("/recruiter/shortlists", "POST", {
    name: trimmed,
    ...(candidateId ? { candidateId } : {}),
  })
}

/** Add a candidate to a shortlist (adding twice is fine). */
export async function addToShortlist(shortlistId: string, candidateId: string) {
  if (!UUID.test(shortlistId) || !UUID.test(candidateId)) return bad
  return call<{ added: boolean }>(
    `/recruiter/shortlists/${shortlistId}/candidates/${candidateId}`,
    "PUT"
  )
}

/** Take a candidate off a shortlist. */
export async function removeFromShortlist(shortlistId: string, candidateId: string) {
  if (!UUID.test(shortlistId) || !UUID.test(candidateId)) return bad
  return call<{ ok: true }>(
    `/recruiter/shortlists/${shortlistId}/candidates/${candidateId}`,
    "DELETE"
  )
}

/** Delete a shortlist. */
export async function deleteShortlist(shortlistId: string) {
  if (!UUID.test(shortlistId)) return bad
  return call<{ ok: true }>(`/recruiter/shortlists/${shortlistId}`, "DELETE")
}

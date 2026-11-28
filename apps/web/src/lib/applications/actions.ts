"use server"

import { revalidatePath } from "next/cache"

import type { ApplicationStage, ApplyInput } from "@lynx/shared/applications"

import { apiFetchAsUser } from "@/lib/api/server"

export type ApplicationActionResult<T = undefined> =
  { ok: true; data: T } | { ok: false; error: string }

async function call<T>(
  path: string,
  method: string,
  body?: unknown
): Promise<ApplicationActionResult<T>> {
  const res = await apiFetchAsUser(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (res.ok) return { ok: true, data: data as T }
  return { ok: false, error: data?.error ?? `http_${res.status}` }
}

/** Apply to an affiliated job. */
export async function applyToJob(input: ApplyInput) {
  const result = await call<{ id: string }>("/me/applications", "POST", input)
  revalidatePath("/app", "layout")
  return result
}

/** Withdraw an application. */
export async function withdrawApplication(id: string) {
  const result = await call(`/me/applications/${encodeURIComponent(id)}/withdraw`, "POST")
  revalidatePath("/app/applications")
  return result
}

/** Move an applicant to another stage (the candidate is notified). */
export async function setApplicationStage(id: string, stage: ApplicationStage) {
  const result = await call<{ id: string; stage: ApplicationStage }>(
    `/recruiter/applications/${encodeURIComponent(id)}/stage`,
    "POST",
    { stage }
  )
  revalidatePath("/recruiter/jobs", "layout")
  return result
}

/** How many notifications are unread (the bell asks on every page change). */
export async function unreadNotifications(): Promise<number> {
  const res = await apiFetchAsUser("/me/notifications/unread")
  if (!res.ok) return 0
  return ((await res.json()) as { unread: number }).unread
}

/** Mark every notification as read (opening the notifications page). */
export async function markNotificationsRead() {
  await apiFetchAsUser("/me/notifications/read", { method: "POST" })
}

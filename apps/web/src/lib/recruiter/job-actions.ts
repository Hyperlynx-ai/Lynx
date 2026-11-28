"use server"

import { revalidatePath } from "next/cache"

import type { JobDraftInput, PostingInput } from "@lynx/shared/postings"

import { apiFetchAsUser } from "@/lib/api/server"

import type { Posting } from "./jobs"

export type JobActionResult<T> =
  { ok: true; data: T } | { ok: false; error: string; problems?: string[] }

async function call<T>(path: string, method: string, body?: unknown): Promise<JobActionResult<T>> {
  const res = await apiFetchAsUser(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = (await res.json().catch(() => null)) as
    (T & { error?: string; problems?: string[] }) | null
  if (method !== "POST" || !path.endsWith("/draft-description")) {
    revalidatePath("/recruiter", "layout")
  }
  if (res.ok) return { ok: true, data: data as T }
  return { ok: false, error: data?.error ?? `http_${res.status}`, problems: data?.problems }
}

/** Save a new job as a draft. */
export async function createJob(input: PostingInput) {
  return call<{ job: Posting }>("/recruiter/jobs", "POST", input)
}

/** Save changes to a job. */
export async function updateJob(id: string, input: PostingInput) {
  return call<{ job: Posting }>(`/recruiter/jobs/${encodeURIComponent(id)}`, "PUT", input)
}

/** Publish, close or reopen a job. */
export async function setJobStatus(id: string, status: "published" | "closed") {
  return call<{ job: Posting }>(`/recruiter/jobs/${encodeURIComponent(id)}/status`, "POST", {
    status,
  })
}

/** Delete a draft. */
export async function deleteJob(id: string) {
  return call<{ ok: true }>(`/recruiter/jobs/${encodeURIComponent(id)}`, "DELETE")
}

/** Ask Lynx for a first draft of the description. */
export async function draftDescription(input: JobDraftInput) {
  return call<{ description: string; leftOut: string[] }>(
    "/recruiter/jobs/draft-description",
    "POST",
    input
  )
}

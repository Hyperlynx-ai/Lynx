import type { paths } from "@lynx/types/api"

import { apiFetchAsUser } from "@/lib/api/server"

type Ok<P extends keyof paths> = paths[P] extends {
  get: { responses: { 200: { content: { "application/json": infer T } } } }
}
  ? T
  : never

export type ReviewQueue = Ok<"/admin/interviews">
export type QueuedInterview = ReviewQueue["interviews"][number]
export type InterviewToReview = Ok<"/admin/interviews/{id}">["interview"]

async function get<T>(path: string): Promise<{ data: T | null; status: number }> {
  const res = await apiFetchAsUser(path)
  return { data: res.ok ? ((await res.json()) as T) : null, status: res.status }
}

/** Proctored interviews to review (oldest first) or reviewed (newest first). */
export const getReviewQueue = (state: "to_review" | "reviewed") =>
  get<ReviewQueue>(`/admin/interviews?state=${state}`)

/** One proctored interview with its recording, flagged moments and transcript. */
export const getInterviewToReview = (id: string) =>
  get<Ok<"/admin/interviews/{id}">>(`/admin/interviews/${encodeURIComponent(id)}`)

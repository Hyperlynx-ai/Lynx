import type { paths } from "@lynx/types/api"

import { apiFetchAsUser } from "@/lib/api/server"

type Ok<P extends keyof paths> = paths[P] extends {
  get: { responses: { 200: { content: { "application/json": infer T } } } }
}
  ? T
  : never

export type MyInterviews = Ok<"/me/interviews">
export type InterviewSummary = MyInterviews["interviews"][number]
export type InterviewDetail = Ok<"/me/interviews/{id}">["interview"]

async function get<T>(path: string): Promise<{ data: T | null; status: number }> {
  const res = await apiFetchAsUser(path)
  return { data: res.ok ? ((await res.json()) as T) : null, status: res.status }
}

/** The candidate's interviews, newest first. */
export const getMyInterviews = () => get<MyInterviews>("/me/interviews")

/** One of the candidate's interviews, with its transcript. */
export const getInterview = (id: string) =>
  get<Ok<"/me/interviews/{id}">>(`/me/interviews/${encodeURIComponent(id)}`)

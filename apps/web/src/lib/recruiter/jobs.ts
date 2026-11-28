import type { paths } from "@lynx/types/api"

import { apiFetchAsUser } from "@/lib/api/server"

export type JobList =
  paths["/recruiter/jobs"]["get"]["responses"]["200"]["content"]["application/json"]
export type PostingDetails =
  paths["/recruiter/jobs/{id}"]["get"]["responses"]["200"]["content"]["application/json"]
export type Posting = PostingDetails["job"]
/** A job in the list, with how many applied. */
export type ListedJob = JobList["jobs"][number]

/** The company's jobs, or null if the API failed (404: no company yet). */
export async function getJobs(): Promise<{ data: JobList | null; status: number }> {
  const res = await apiFetchAsUser("/recruiter/jobs")
  return { data: res.ok ? ((await res.json()) as JobList) : null, status: res.status }
}

/** One of the company's jobs, or null (with the HTTP status). */
export async function getJob(id: string): Promise<{ data: PostingDetails | null; status: number }> {
  const res = await apiFetchAsUser(`/recruiter/jobs/${encodeURIComponent(id)}`)
  return { data: res.ok ? ((await res.json()) as PostingDetails) : null, status: res.status }
}

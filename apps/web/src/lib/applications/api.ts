import type { paths } from "@lynx/types/api"

import { apiFetchAsUser } from "@/lib/api/server"

type Ok<P extends keyof paths> = paths[P] extends {
  get: { responses: { 200: { content: { "application/json": infer T } } } }
}
  ? T
  : never

export type ApplyContext = Ok<"/me/applications/apply/{jobId}">
export type MyApplications = Ok<"/me/applications">
export type MyApplication = MyApplications["applications"][number]
export type Pipeline = Ok<"/recruiter/jobs/{id}/applications">
export type Applicant = Pipeline["applications"][number]
export type ApplicantDetails = Ok<"/recruiter/applications/{id}">["application"]
export type Notifications = Ok<"/me/notifications">
export type AppNotification = Notifications["notifications"][number]

async function get<T>(path: string): Promise<{ data: T | null; status: number }> {
  const res = await apiFetchAsUser(path)
  return { data: res.ok ? ((await res.json()) as T) : null, status: res.status }
}

/** What applying to an affiliated job needs (questions, CV versions, an earlier application). */
export const getApplyContext = (jobId: string) =>
  get<ApplyContext>(`/me/applications/apply/${encodeURIComponent(jobId)}`)

/** The candidate's applications. */
export const getMyApplications = () => get<MyApplications>("/me/applications")

/** A job's applicants (approved companies only: 403 otherwise). */
export const getPipeline = (postingId: string) =>
  get<Pipeline>(`/recruiter/jobs/${encodeURIComponent(postingId)}/applications`)

/** One applicant with contact details, the CV sent, answers and history. */
export const getApplicant = (id: string) =>
  get<{ application: ApplicantDetails }>(`/recruiter/applications/${encodeURIComponent(id)}`)

/** The signed-in user's latest notifications. */
export const getNotifications = () => get<Notifications>("/me/notifications")

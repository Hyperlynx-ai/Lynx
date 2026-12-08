/**
 * The job a job-track interview is about (chunk 5.7, ADR 0013): what
 * services/ai gets to plan the questions and to score the answers against.
 * Only the job's public details, never anything about the candidate.
 */

import type { InterviewRow, InterviewStore } from "./store.js"

/**
 * Whether a job interview counts for the application (public.application_create):
 * it started and ended, completed or not. One that failed on our side doesn't.
 */
export const jobInterviewTaken = (row: Pick<InterviewRow, "started_at" | "status">) =>
  row.started_at !== null && (row.status === "completed" || row.status === "abandoned")

/** services/ai's JobBrief limits (lynx_ai/interview_plan.py). */
export const JOB_TITLE_MAX = 300
export const JOB_COMPANY_MAX = 200
export const JOB_DESCRIPTION_MAX = 8000

export type JobBrief = { title: string; company: string | null; description: string | null }

/** A description as plain text: job boards send HTML. */
export function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * The job brief for a job-track interview, or null on other tracks. The
 * title and company are the ones the interview started with; the
 * description is the job's current one (null once the job is gone).
 */
export async function jobBrief(
  store: InterviewStore,
  row: Pick<InterviewRow, "track" | "job_id" | "job_title" | "job_company">
): Promise<JobBrief | null> {
  if (row.track !== "job") return null
  const live = row.job_id ? await store.job(row.job_id) : null
  const title = (row.job_title ?? live?.title ?? "").trim()
  if (!title) return null
  const company = (row.job_company ?? live?.company ?? "").trim()
  const description = live?.description ? plainText(live.description) : ""
  return {
    title: title.slice(0, JOB_TITLE_MAX),
    company: company ? company.slice(0, JOB_COMPANY_MAX) : null,
    description: description ? description.slice(0, JOB_DESCRIPTION_MAX) : null,
  }
}

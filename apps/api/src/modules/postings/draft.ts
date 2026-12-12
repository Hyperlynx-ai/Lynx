import { z } from "zod"

import { COUNTRIES } from "../../shared/candidate.js"
import { FIELDS_OF_WORK } from "../../shared/jobs.js"
import type { JobDraftInput } from "../../shared/postings.js"
import { AiUsage, type AiClient } from "../ai/client.js"

const DraftResponse = z.object({
  description: z.string(),
  left_out: z.array(z.string()),
  usage: AiUsage,
})

/**
 * Lynx writes a job's description (AI task job_draft), for the job form
 * (4.2) and the chat (7.4): a new one from the details and notes, or
 * `current` reworked as the notes ask. Throws AiError.
 */
export async function draftDescription(
  aiClient: AiClient,
  userId: string,
  company: { name: string; about: string | null },
  job: JobDraftInput,
  current?: string
): Promise<{ description: string; leftOut: string[] }> {
  const country = job.country
    ? (COUNTRIES[job.country as keyof typeof COUNTRIES] ?? job.country)
    : null
  const result = await aiClient.call(
    "job_draft",
    current ? "/v1/jobs/rework" : "/v1/jobs/draft",
    {
      title: job.title,
      company: company.name,
      company_about: company.about,
      employment_type: job.employmentType,
      seniority: job.seniority,
      field: FIELDS_OF_WORK[job.field as keyof typeof FIELDS_OF_WORK] ?? job.field,
      location: [job.city, country].filter(Boolean).join(", ") || null,
      remote: job.remote,
      salary: job.salary,
      notes: job.notes,
      ...(current ? { current } : {}),
    },
    userId,
    DraftResponse
  )
  return { description: result.description, leftOut: result.left_out }
}

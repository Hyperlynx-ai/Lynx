// GENERATED from packages/shared/src/applications.ts by scripts/shared-sync.mjs.
// Do not edit: change the original and run `pnpm shared:sync`.

import { z } from "zod"

/**
 * Applications to affiliated jobs (chunk 4.3, ADR 0012): pipeline stages,
 * how candidates and recruiters see them, and the apply form. Values match
 * supabase/migrations/*_applications.sql.
 */

/** The recruiter's pipeline. */
export const APPLICATION_STAGES = {
  new: "New",
  shortlisted: "Shortlisted",
  hired: "Hired",
  rejected: "Rejected",
} as const

/** The same stages in the candidate's words ("rejected" is shown neutrally). */
export const CANDIDATE_STAGES = {
  new: "Applied",
  shortlisted: "Shortlisted",
  hired: "Hired",
  rejected: "Not selected",
} as const

/** Badge tones: good news in mint, everything else neutral (skill: Status). */
export const STAGE_TONES = {
  new: "neutral",
  shortlisted: "accent",
  hired: "accent",
  rejected: "neutral",
} as const

const keys = <T extends Record<string, string>>(o: T) =>
  Object.keys(o) as [keyof T & string, ...(keyof T & string)[]]

export const ApplicationStage = z.enum(keys(APPLICATION_STAGES))
export type ApplicationStage = z.infer<typeof ApplicationStage>

export const MAX_NOTE = 1000
export const MAX_ANSWER = 1000

/** What a candidate sends when applying. */
export const ApplyInput = z.object({
  /** The job's id in the feed. */
  jobId: z.uuid(),
  cvVersionId: z.uuid(),
  /** One answer per screening question, in order. */
  answers: z.array(z.string().trim().min(2).max(MAX_ANSWER)).max(3),
  note: z.string().trim().max(MAX_NOTE).nullable(),
})
export type ApplyInput = z.infer<typeof ApplyInput>

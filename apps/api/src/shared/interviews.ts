// GENERATED from packages/shared/src/interviews.ts by scripts/shared-sync.mjs.
// Do not edit: change the original and run `pnpm shared:sync`.

import { z } from "zod"

/**
 * Lynx's interviews (Phase 5, ADR 0013): kinds, tracks, length, statuses and
 * the transcript the agent reports. Values match
 * supabase/migrations/*_interviews.sql and services/interview-agent.
 */

/** Planned length in minutes (owner decision 2026-12-03). */
export const INTERVIEW_MINUTES = 12

/**
 * Limits (owner decision 2026-12-03), enforced by `public.interview_create`;
 * these copies only explain them to the candidate.
 */
export const PRACTICE_PER_DAY = 3
export const VERIFICATION_EVERY_DAYS = 30

export const INTERVIEW_KINDS = {
  practice: "Practice interview",
  verification: "Verification interview",
  job: "Job interview",
} as const

export const INTERVIEW_TRACKS = {
  behavioral: "Behavioral",
  technical: "Technical",
  global_fit: "Working abroad",
  career_coach: "Career coach",
} as const

export const INTERVIEW_STATUSES = {
  created: "Starting",
  live: "In progress",
  completed: "Completed",
  no_show: "Not joined",
  failed: "Didn't work",
  abandoned: "Left early",
} as const

const keys = <T extends Record<string, string>>(o: T) =>
  Object.keys(o) as [keyof T & string, ...(keyof T & string)[]]

export const InterviewKind = z.enum(keys(INTERVIEW_KINDS))
export const InterviewTrack = z.enum(keys(INTERVIEW_TRACKS))
export type InterviewTrack = z.infer<typeof InterviewTrack>
export const InterviewStatus = z.enum(keys(INTERVIEW_STATUSES))
export type InterviewStatus = z.infer<typeof InterviewStatus>

/** What a candidate sends to start an interview (5.1; the consent screen comes in 5.2). */
export const StartInterviewInput = z.object({
  kind: z.enum(["practice", "verification"]),
  track: InterviewTrack,
  /** Lynx hears and sees the candidate: required (policy PRIV-03). */
  consent: z.literal(true),
  /** Verification only; practice interviews are never shared. */
  shareResults: z.boolean().default(true),
  shareRecording: z.boolean().default(false),
})
export type StartInterviewInput = z.infer<typeof StartInterviewInput>

export const TranscriptEntry = z.object({
  role: z.enum(["interviewer", "candidate"]),
  text: z.string().max(4000),
  /** Seconds from the start of the interview. */
  at: z
    .number()
    .min(0)
    .max(24 * 3600),
})

/** What the agent reports when an interview ends. */
export const InterviewFinishedInput = z.object({
  status: z.enum(["completed", "abandoned", "no_show", "failed"]),
  transcript: z.array(TranscriptEntry).max(400),
  durationS: z
    .number()
    .int()
    .min(0)
    .max(24 * 3600),
  reason: z.string().max(60),
})
export type InterviewFinishedInput = z.infer<typeof InterviewFinishedInput>

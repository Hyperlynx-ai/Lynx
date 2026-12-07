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

/** The planned questions' stages, in order, after the opening question (5.3). */
export const PLAN_STAGES = ["cv", "cv", "track", "track", "motivation"] as const

/** Main questions in an interview: the opening plus the five planned ones. */
export const INTERVIEW_QUESTIONS = 1 + PLAN_STAGES.length

const short = (max: number) => z.string().trim().min(1).max(max)

/** One planned question in three difficulties (services/ai interview_plan). */
export const PlannedQuestion = z.object({
  stage: z.enum(["cv", "track", "motivation"]),
  topic: short(100),
  easier: short(300),
  standard: short(300),
  harder: short(300),
})

/** The questions for one interview, from the candidate's profile and CV (5.3). */
export const InterviewPlan = z.object({
  fieldOfWork: short(80),
  level: z.enum(["student", "fresher", "junior", "mid", "senior"]),
  strengths: z.array(short(120)).max(4),
  gaps: z.array(short(120)).max(3),
  claims: z.array(short(200)).max(2),
  questions: z.array(PlannedQuestion).length(PLAN_STAGES.length),
})
export type InterviewPlan = z.infer<typeof InterviewPlan>

/** A main question Lynx asked: which one, at what difficulty, and when. */
export const AskedQuestion = z.object({
  /** 1 is the opening question. */
  n: z.number().int().min(1).max(INTERVIEW_QUESTIONS),
  topic: short(100),
  /** 1 easier, 2 standard, 3 harder. */
  level: z.number().int().min(1).max(3),
  /** Lynx's quick read of the answer before it, which moved the level. */
  previous: z.enum(["strong", "adequate", "weak", "none"]),
  at: z
    .number()
    .min(0)
    .max(24 * 3600),
})

/** The plan the agent used (from services/ai, or its own fallback) and how it went. */
export const UsedPlan = InterviewPlan.extend({
  source: z.enum(["ai", "fallback"]),
  asked: z.array(AskedQuestion).max(INTERVIEW_QUESTIONS),
})
export type UsedPlan = z.infer<typeof UsedPlan>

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
  /** Missing when the interview ended before Lynx asked its first question. */
  plan: UsedPlan.optional(),
})
export type InterviewFinishedInput = z.infer<typeof InterviewFinishedInput>

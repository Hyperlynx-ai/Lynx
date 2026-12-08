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

// Scorecard (5.4) --------------------------------------------------------------

/**
 * The skills Lynx scores on each track, 1 to 5 each. Fixed per track so
 * every candidate on a track is scored on the same things, and recruiters
 * see the same labels. The keys are what services/ai returns.
 */
export const SCORE_SKILLS = {
  behavioral: {
    communication: "Communication",
    examples: "Clear examples",
    ownership: "Ownership",
    collaboration: "Working with others",
    reflection: "Learning from experience",
  },
  technical: {
    communication: "Communication",
    knowledge: "Field knowledge",
    problem_solving: "Problem solving",
    hands_on: "Hands-on experience",
    rigour: "Checking their work",
  },
  global_fit: {
    communication: "Communication",
    adaptability: "Adapting to a new place",
    market: "Knowing the target market",
    planning: "A realistic plan",
    motivation: "Motivation",
  },
  career_coach: {
    communication: "Communication",
    self_awareness: "Self-awareness",
    goals: "Clear goals",
    job_search: "Job search approach",
    next_steps: "Next steps",
  },
} as const satisfies Record<InterviewTrack, Record<string, string>>

/** A verification interview scoring this or more earns "Lynx Verified" (ADR 0013). */
export const VERIFIED_MIN_SCORE = 70
/** How long "Lynx Verified" lasts after the interview. */
export const VERIFIED_VALID_DAYS = 365

/** Where scoring stands: null until the candidate first opens the interview. */
export const SCORE_STATUSES = {
  scoring: "Scoring",
  done: "Scored",
  failed: "Not scored",
  skipped: "Too short to score",
} as const
export const ScoreStatus = z.enum(keys(SCORE_STATUSES))
export type ScoreStatus = z.infer<typeof ScoreStatus>

export const SkillScore = z.object({
  /** A key of SCORE_SKILLS for the interview's track. */
  skill: short(40),
  score: z.number().int().min(1).max(5),
  /** The candidate's own words, checked against the transcript; null if none fit. */
  evidence: short(300).nullable(),
  /** Why this score, one sentence. */
  note: short(300),
})
export type SkillScore = z.infer<typeof SkillScore>

/** For each main question: what a stronger answer would have added. */
export const QuestionFeedback = z.object({
  n: z.number().int().min(1).max(INTERVIEW_QUESTIONS),
  topic: short(100),
  stronger: short(400),
})

/** Lynx's scorecard for one interview (5.4). No verdict: people decide (AI-05). */
export const Scorecard = z.object({
  /** 0-100: the average skill score times 20 (see overallScore). */
  overall: z.number().int().min(0).max(100),
  skills: z.array(SkillScore).min(1).max(5),
  strengths: z.array(short(300)).max(3),
  improvements: z.array(short(300)).max(3),
  questions: z.array(QuestionFeedback).max(INTERVIEW_QUESTIONS),
  /** Which model scored it, and the rubric version (for audits; no personal data). */
  model: short(120),
  rubric: short(20),
})
export type Scorecard = z.infer<typeof Scorecard>

/** The rubric's version: change it when SCORE_SKILLS or the scoring prompt changes. */
export const SCORE_RUBRIC = "2026-12-07"

/** The overall score: the average of the skill scores (1-5) times 20, so 3.5 is 70. */
export function overallScore(skills: readonly { score: number }[]): number {
  if (!skills.length) return 0
  const mean = skills.reduce((sum, s) => sum + s.score, 0) / skills.length
  return Math.round(mean * 20)
}

/**
 * "Lynx Verified" (ADR 0013): a completed verification interview, scored
 * VERIFIED_MIN_SCORE or more, less than VERIFIED_VALID_DAYS old. Returns
 * when it stops being valid, or null. Proctoring flags (5.6) will also hold
 * it while they wait for review.
 */
export function verifiedUntil(
  interview: {
    kind: string
    status: string
    score: number | null
    endedAt: string | null
  },
  now: number = Date.now()
): Date | null {
  if (interview.kind !== "verification" || interview.status !== "completed") return null
  if (interview.score === null || interview.score < VERIFIED_MIN_SCORE || !interview.endedAt) {
    return null
  }
  const until = new Date(Date.parse(interview.endedAt) + VERIFIED_VALID_DAYS * 86_400_000)
  return until.getTime() > now ? until : null
}

// Recordings (chunk 5.5, ADR 0013) ---------------------------------------------

/**
 * Which interviews are recorded: verification only until there is paid
 * storage, then every interview (owner, 2026-12-08). Recording is part of
 * the verification consent: it can't be switched off (the badge always has
 * a recording an admin can review).
 */
export const RECORDED_KINDS: readonly string[] = ["verification"]
export const isRecorded = (kind: string) => RECORDED_KINDS.includes(kind)

/** Kept this long after the interview, then deleted (30 days until Supabase Pro, then 180). */
export const RECORDING_KEEP_DAYS = 30

/**
 * The largest recording we upload. Supabase's free plan takes files up to
 * 50 MB; the browser records about 330 kbit/s (about 30 MB for 12 minutes)
 * and stops recording before this.
 */
export const RECORDING_MAX_BYTES = 45 * 1024 * 1024

/** What the browser records: WebM (Chrome, Firefox, Edge) or MP4 (Safari). */
export const RECORDING_MEDIA_TYPES = ["video/webm", "video/mp4"] as const
export const RecordingMediaType = z.enum(RECORDING_MEDIA_TYPES)
export type RecordingMediaType = z.infer<typeof RecordingMediaType>

export const RECORDING_STATUSES = {
  uploading: "Uploading",
  ready: "Saved",
  failed: "Didn't upload",
  deleted: "Deleted",
} as const
export const RecordingStatus = z.enum(keys(RECORDING_STATUSES))
export type RecordingStatus = z.infer<typeof RecordingStatus>

/** When a recording made at `at` (the interview's end) is deleted. */
export function recordingKeptUntil(at: string | Date): Date {
  return new Date(new Date(at).getTime() + RECORDING_KEEP_DAYS * 86_400_000)
}

/** The candidate's sharing choices for a verification interview, changeable later. */
export const InterviewSharingInput = z
  .object({
    shareResults: z.boolean().optional(),
    shareRecording: z.boolean().optional(),
  })
  .refine((v) => v.shareResults !== undefined || v.shareRecording !== undefined, {
    message: "Change at least one choice",
  })
export type InterviewSharingInput = z.infer<typeof InterviewSharingInput>

/** What the browser tells apps/api before uploading a recording. */
export const RecordingUploadInput = z.object({
  mediaType: RecordingMediaType,
  bytes: z.number().int().min(1).max(RECORDING_MAX_BYTES),
})
export type RecordingUploadInput = z.infer<typeof RecordingUploadInput>

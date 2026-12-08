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
  /** About one job (5.7): its questions come from the job description. */
  job: "Job",
} as const

/** The tracks a candidate picks on the interviews page; "job" starts from a job page. */
export const CHOOSABLE_TRACKS = ["behavioral", "technical", "global_fit", "career_coach"] as const

export const INTERVIEW_STATUSES = {
  created: "Starting",
  live: "In progress",
  completed: "Completed",
  no_show: "Not joined",
  failed: "Didn't work",
  abandoned: "Left early",
} as const

const keys = <T extends Record<string, unknown>>(o: T) =>
  Object.keys(o) as [keyof T & string, ...(keyof T & string)[]]

export const InterviewKind = z.enum(keys(INTERVIEW_KINDS))
export type InterviewKind = z.infer<typeof InterviewKind>
export const InterviewTrack = z.enum(keys(INTERVIEW_TRACKS))
export type InterviewTrack = z.infer<typeof InterviewTrack>
export const InterviewStatus = z.enum(keys(INTERVIEW_STATUSES))
export type InterviewStatus = z.infer<typeof InterviewStatus>

/**
 * What a candidate sends to start an interview (5.1). A job interview (5.7)
 * names the job from the feed: a practice interview for any job (track
 * "job"), or the interview an affiliated job asks for before applying (kind
 * "job").
 */
export const StartInterviewInput = z
  .object({
    kind: InterviewKind,
    track: InterviewTrack,
    /** The job in the feed (public.jobs), for the "job" track. */
    jobId: z.uuid().optional(),
    /** Lynx hears and sees the candidate: required (policy PRIV-03). */
    consent: z.literal(true),
    /** Verification only; practice interviews are never shared. */
    shareResults: z.boolean().default(true),
    shareRecording: z.boolean().default(false),
  })
  .refine((v) => (v.track === "job") === Boolean(v.jobId), {
    message: "A job interview needs its job, and only a job interview has one",
    path: ["jobId"],
  })
  .refine((v) => v.kind !== "job" || v.track === "job", {
    message: "A job interview is on the job track",
    path: ["track"],
  })
  .refine((v) => v.kind !== "verification" || v.track !== "job", {
    message: "Verification interviews aren't about one job",
    path: ["track"],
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
  /** About one job (5.7, owner 2026-12-09): measured against its description. */
  job: {
    communication: "Communication",
    role_knowledge: "Knowledge for the role",
    experience: "Relevant experience",
    problem_solving: "Problem solving",
    motivation: "Motivation for the role",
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
export const SCORE_RUBRIC = "2026-12-09"

/** The overall score: the average of the skill scores (1-5) times 20, so 3.5 is 70. */
export function overallScore(skills: readonly { score: number }[]): number {
  if (!skills.length) return 0
  const mean = skills.reduce((sum, s) => sum + s.score, 0) / skills.length
  return Math.round(mean * 20)
}

/**
 * "Lynx Verified" (ADR 0013): a completed verification interview, scored
 * VERIFIED_MIN_SCORE or more, less than VERIFIED_VALID_DAYS old, and not
 * held by proctoring (5.6: flags waiting for review, or upheld). Returns
 * when it stops being valid, or null.
 */
export function verifiedUntil(
  interview: {
    kind: string
    status: string
    score: number | null
    endedAt: string | null
    /** Proctoring (5.6); absent or null for interviews that weren't proctored. */
    integrity?: string | null
    integrityReview?: string | null
  },
  now: number = Date.now()
): Date | null {
  if (interview.kind !== "verification" || interview.status !== "completed") return null
  if (verificationHold(interview)) return null
  if (interview.score === null || interview.score < VERIFIED_MIN_SCORE || !interview.endedAt) {
    return null
  }
  const until = new Date(Date.parse(interview.endedAt) + VERIFIED_VALID_DAYS * 86_400_000)
  return until.getTime() > now ? until : null
}

// Recordings (chunk 5.5, ADR 0013) ---------------------------------------------

/**
 * Which interviews are recorded: verification and the job interviews
 * recruiters ask for until there is paid storage, then every interview
 * (owner, 2026-12-08 and 2026-12-09). Recording is part of their consent: it
 * can't be switched off (an admin can always review what a recruiter or the
 * badge relies on).
 */
export const RECORDED_KINDS: readonly string[] = ["verification", "job"]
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

// Proctoring (chunk 5.6, ADR 0013) ---------------------------------------------

/** Which interviews are proctored: verification (owner, 2026-12-08) and job (2026-12-09). */
export const PROCTORED_KINDS: readonly string[] = ["verification", "job"]
export const isProctored = (kind: string) => PROCTORED_KINDS.includes(kind)

/**
 * What the candidate's browser flags (ADR 0013: flag, never fail). Each is
 * flagged only once it has lasted `confirmS` seconds, so a glance or a quick
 * look at notes isn't. `notice` is the calm line shown in the room while it
 * lasts; `snapshot` says whether a small picture is kept of the moment.
 */
export const PROCTORING_FLAGS = {
  no_face: {
    label: "No face in view",
    notice: "We can't see your face. Sit facing the camera.",
    confirmS: 5,
    snapshot: true,
  },
  several_faces: {
    label: "More than one person",
    notice: "We can see more than one person. Only you should be in view.",
    confirmS: 3,
    snapshot: true,
  },
  looking_away: {
    label: "Turned away from the screen",
    notice: "Try to keep facing the screen while you answer.",
    confirmS: 8,
    snapshot: true,
  },
  phone: {
    label: "Phone in view",
    notice: "We can see a phone. Put it away until the interview ends.",
    confirmS: 2,
    snapshot: true,
  },
  camera_covered: {
    label: "Camera covered or dark",
    notice: "Your camera looks covered or very dark.",
    confirmS: 5,
    snapshot: true,
  },
  camera_off: {
    label: "Camera off",
    notice: "Your camera is off. Turn it back on to continue.",
    confirmS: 5,
    snapshot: false,
  },
  tab_hidden: {
    label: "Left the interview tab",
    notice: "You left the interview tab. Stay on this page until the end.",
    confirmS: 2,
    snapshot: false,
  },
  focus_lost: {
    label: "Used another window",
    notice: "You switched to another window. Stay on this page until the end.",
    confirmS: 5,
    snapshot: false,
  },
  fullscreen_exit: {
    label: "Left full screen",
    notice: "You left full screen.",
    confirmS: 2,
    snapshot: false,
  },
} as const
export const ProctoringFlag = z.enum(keys(PROCTORING_FLAGS))
export type ProctoringFlag = z.infer<typeof ProctoringFlag>

/** Which checks the browser could run: the camera checks need MediaPipe. */
export const PROCTORING_CHECKS = ["face", "phone", "tab", "fullscreen"] as const
export const ProctoringCheck = z.enum(PROCTORING_CHECKS)
export type ProctoringCheck = z.infer<typeof ProctoringCheck>

/** The browser started watching (sent once, when Lynx joins). */
export const ProctoringStartInput = z.object({
  checks: z.array(ProctoringCheck).max(PROCTORING_CHECKS.length),
})
export type ProctoringStartInput = z.infer<typeof ProctoringStartInput>

/** Longest interview the times can describe, with room to spare. */
const MAX_SECONDS = 2 * 60 * 60

/** One flagged moment: when it began (seconds into the interview) and how long it lasted. */
export const ProctoringEvent = z.object({
  kind: ProctoringFlag,
  at: z.number().int().min(0).max(MAX_SECONDS),
  durationS: z.number().int().min(0).max(MAX_SECONDS),
})
export type ProctoringEvent = z.infer<typeof ProctoringEvent>

/** A snapshot is a small JPEG (320x180), sent as base64. */
export const SNAPSHOT_MAX_BYTES = 100 * 1024
export const PROCTORING_MAX_EVENTS = 120
export const PROCTORING_MAX_SNAPSHOTS = 30

/** What the browser sends as flagged moments end (a few at a time). */
export const ProctoringReport = z.object({
  events: z
    .array(
      ProctoringEvent.extend({
        snapshot: z
          .string()
          .max(Math.ceil((SNAPSHOT_MAX_BYTES * 4) / 3) + 4)
          .optional(),
      })
    )
    .min(1)
    .max(20),
})
export type ProctoringReport = z.infer<typeof ProctoringReport>

/** Snapshots are kept as long as recordings (owner, 2026-12-08; PRIV-06 says 180 with Pro). */
export const SNAPSHOT_KEEP_DAYS = RECORDING_KEEP_DAYS

export const INTEGRITY_SUMMARIES = {
  clear: "Clear",
  minor: "Minor flags",
  needs_review: "Needs review",
} as const
export const IntegritySummary = z.enum(keys(INTEGRITY_SUMMARIES))
export type IntegritySummary = z.infer<typeof IntegritySummary>

/** The Hyperlynx team's decision on an interview that needed review (AI-05). */
export const INTEGRITY_REVIEWS = { cleared: "Cleared", upheld: "Upheld" } as const
export const IntegrityReview = z.enum(keys(INTEGRITY_REVIEWS))
export type IntegrityReview = z.infer<typeof IntegrityReview>

/** When flags add up to "needs review" (ADR 0013). */
export const NEEDS_REVIEW = {
  /** Flagged even once. */
  always: ["several_faces", "phone"] as readonly string[],
  /** Seconds in all with no face, a covered camera or the camera off. */
  outOfViewS: 60,
  lookingAwayS: 120,
  tabHiddenS: 30,
  tabHiddenTimes: 3,
  focusLostS: 60,
  focusLostTimes: 5,
} as const

const OUT_OF_VIEW: readonly string[] = ["no_face", "camera_covered", "camera_off"]

/**
 * The integrity summary of a proctored interview: "clear" with no flags,
 * "needs review" when they add up (NEEDS_REVIEW) or when the browser couldn't
 * watch the camera (`checks` without "face", or null when proctoring never
 * started), otherwise "minor". A person decides what it means (AI-05).
 */
export function integritySummary(
  checks: readonly string[] | null,
  events: readonly { kind: string; durationS: number }[]
): IntegritySummary {
  if (!checks || !checks.includes("face")) return "needs_review"
  if (!events.length) return "clear"
  const total = (kinds: readonly string[]) =>
    events.filter((e) => kinds.includes(e.kind)).reduce((sum, e) => sum + e.durationS, 0)
  const times = (kind: string) => events.filter((e) => e.kind === kind).length
  const review =
    events.some((e) => NEEDS_REVIEW.always.includes(e.kind)) ||
    total(OUT_OF_VIEW) >= NEEDS_REVIEW.outOfViewS ||
    total(["looking_away"]) >= NEEDS_REVIEW.lookingAwayS ||
    total(["tab_hidden"]) >= NEEDS_REVIEW.tabHiddenS ||
    times("tab_hidden") >= NEEDS_REVIEW.tabHiddenTimes ||
    total(["focus_lost"]) >= NEEDS_REVIEW.focusLostS ||
    times("focus_lost") >= NEEDS_REVIEW.focusLostTimes
  return review ? "needs_review" : "minor"
}

/**
 * Why a verification interview doesn't give the badge because of
 * proctoring: flags waiting for the Hyperlynx team, or flags they upheld.
 */
export function verificationHold(interview: {
  integrity?: string | null
  integrityReview?: string | null
}): "under_review" | "upheld" | null {
  if (interview.integrityReview === "upheld") return "upheld"
  if (interview.integrity === "needs_review" && interview.integrityReview !== "cleared") {
    return "under_review"
  }
  return null
}

/** What recruiters see of proctoring (owner, 2026-12-08): the summary, never the flags. */
export const RECRUITER_INTEGRITY = {
  clear: "Integrity checks clear",
  minor: "Minor integrity flags",
  under_review: "Integrity under review",
  cleared: "Integrity cleared after review",
} as const
export type RecruiterIntegrity = keyof typeof RECRUITER_INTEGRITY

export function recruiterIntegrity(interview: {
  integrity?: string | null
  integrityReview?: string | null
}): RecruiterIntegrity | null {
  if (interview.integrityReview === "cleared") return "cleared"
  if (interview.integrityReview === "upheld" || !interview.integrity) return null
  return interview.integrity === "needs_review"
    ? "under_review"
    : (interview.integrity as "clear" | "minor")
}

/** When a snapshot taken at `at` is deleted. */
export function snapshotKeptUntil(at: string | Date): Date {
  return new Date(new Date(at).getTime() + SNAPSHOT_KEEP_DAYS * 86_400_000)
}

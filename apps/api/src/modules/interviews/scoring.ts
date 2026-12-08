/**
 * Lynx's scorecard for an interview (chunk 5.4, ADR 0013). services/ai's
 * interview_score task rates the track's five skills (1-5) with quotes;
 * this code decides whether there is enough to score, turns the skills into
 * the overall score (packages/shared overallScore) and checks the result
 * fits the Scorecard shape. The badge is worked out when read (verifiedUntil).
 */

import { z } from "zod"

import {
  type InterviewTrack,
  overallScore,
  SCORE_RUBRIC,
  SCORE_SKILLS,
  Scorecard,
  TranscriptEntry,
  UsedPlan,
} from "../../shared/interviews.js"
import { AiUsage } from "../ai/client.js"
import type { JobBrief } from "./jobs.js"

/** Interviews that can be scored: they ended with the candidate there. */
export const SCORABLE = ["completed", "abandoned"] as const

/** Below this, there is too little to score and no AI call is made. */
export const MIN_CANDIDATE_WORDS = 60
export const MIN_CANDIDATE_TURNS = 2

/** A scoring attempt older than this died (the request timed out) and may run again. */
export const SCORING_STALE_MS = 5 * 60_000

type Transcript = z.infer<typeof TranscriptEntry>[]

export const parseTranscript = (raw: unknown): Transcript =>
  z.array(TranscriptEntry).catch([]).parse(raw)

/** Whether the candidate said enough for a fair score. */
export function enoughToScore(transcript: Transcript): boolean {
  const said = transcript.filter((t) => t.role === "candidate" && t.text.trim())
  const words = said.reduce((n, t) => n + t.text.trim().split(/\s+/).length, 0)
  return said.length >= MIN_CANDIDATE_TURNS && words >= MIN_CANDIDATE_WORDS
}

/**
 * What services/ai's POST /v1/interviews/score gets: no name, no contact
 * details. A job interview (5.7) also sends the job, to score against it.
 */
export function scoreRequest(
  row: { kind: string; track: string },
  transcript: Transcript,
  rawPlan: unknown,
  job: JobBrief | null = null
) {
  const plan = UsedPlan.safeParse(rawPlan)
  return {
    track: row.track,
    kind: row.kind,
    ...(job ? { job } : {}),
    field_of_work: plan.success ? plan.data.fieldOfWork : null,
    level: plan.success ? plan.data.level : null,
    asked: plan.success
      ? plan.data.asked.map((q) => ({ n: q.n, topic: q.topic, level: q.level, at: q.at }))
      : [],
    transcript,
  }
}

/** services/ai's answer (snake_case where it differs). */
export const ScoreReply = z.object({
  score: z.object({
    enough: z.boolean(),
    skills: z.array(
      z.object({
        skill: z.string(),
        score: z.number().int(),
        evidence: z.string().nullable(),
        note: z.string(),
      })
    ),
    strengths: z.array(z.string()),
    improvements: z.array(z.string()),
    questions: z.array(z.object({ n: z.number().int(), topic: z.string(), stronger: z.string() })),
  }),
  usage: AiUsage,
})
export type ScoreReply = z.infer<typeof ScoreReply>

/**
 * The scorecard to store, or null if the model found too little to score.
 * Throws (zod) if it doesn't fit: exactly the track's skills, in its order.
 */
export function toScorecard(track: InterviewTrack, reply: ScoreReply): Scorecard | null {
  if (!reply.score.enough) return null
  const expected = Object.keys(SCORE_SKILLS[track])
  const skills = reply.score.skills
  if (skills.map((s) => s.skill).join() !== expected.join()) {
    throw new z.ZodError([
      { code: "custom", path: ["skills"], message: `expected ${expected.join(", ")}`, input: [] },
    ])
  }
  return Scorecard.parse({
    overall: overallScore(skills),
    skills,
    strengths: reply.score.strengths,
    improvements: reply.score.improvements,
    questions: reply.score.questions,
    model: reply.usage.model.slice(0, 120),
    rubric: SCORE_RUBRIC,
  })
}

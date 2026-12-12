import type { preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import {
  IntegrityReview,
  IntegritySummary,
  InterviewKind,
  InterviewStatus,
  InterviewTrack,
  TranscriptEntry,
} from "../../shared/interviews.js"
import { IntegrityView, integrityView, type SnapshotFiles } from "./proctoring.js"
import { type RecordingFiles, RecordingView, recordingView } from "./recordings.js"
import { parseTranscript } from "./scoring.js"
import type { InterviewRow, InterviewStore } from "./store.js"

const ErrorResponse = z.object({ error: z.string() })

const Person = z.object({ name: z.string().nullable(), email: z.string().nullable() })

const QueueInterview = z.object({
  id: z.string(),
  /** Verification, or a job interview (5.7). */
  kind: InterviewKind,
  track: InterviewTrack,
  /** A job interview's job title and company (5.7). */
  jobTitle: z.string().nullable(),
  jobCompany: z.string().nullable(),
  endedAt: z.string().nullable(),
  durationS: z.number().nullable(),
  /** Null until the candidate opens the interview (scoring, 5.4). */
  score: z.number().nullable(),
  integrity: IntegritySummary,
  review: IntegrityReview.nullable(),
  reviewedAt: z.string().nullable(),
  candidate: Person,
  /** How many times each flag was raised. */
  flags: z.record(z.string(), z.number()),
})

const ReviewInterview = QueueInterview.omit({ flags: true }).extend({
  status: InterviewStatus,
  startedAt: z.string().nullable(),
  transcript: z.array(TranscriptEntry),
  recording: RecordingView.nullable(),
  proctoring: IntegrityView,
  /** The note sent to the candidate with an upheld decision. */
  reviewNote: z.string().nullable(),
})

const ReviewInput = z
  .object({
    decision: IntegrityReview,
    note: z.string().trim().max(500).nullable().default(null),
  })
  .refine((v) => v.decision !== "upheld" || Boolean(v.note), {
    message: "Say why, for the candidate",
    path: ["note"],
  })

type AdminInterviewRoutesOptions = {
  requireUser: preHandlerHookHandler
  requireAdmin: preHandlerHookHandler
  interviewStore: InterviewStore | undefined
  recordingFiles?: RecordingFiles | undefined
  snapshotFiles?: SnapshotFiles | undefined
}

const base = (row: InterviewRow) => ({
  id: row.id,
  kind: row.kind,
  track: InterviewTrack.parse(row.track),
  jobTitle: row.job_title,
  jobCompany: row.job_company,
  endedAt: row.ended_at,
  durationS: row.duration_s,
  score: row.score_status === "done" ? row.score : null,
  integrity: row.integrity ?? "needs_review",
  review: row.integrity_review,
  reviewedAt: row.integrity_reviewed_at,
})

/**
 * The Hyperlynx team's review queue for proctored interviews (chunk 5.6, ADR
 * 0013): interviews whose flags add up to "needs review" hold the badge
 * until an admin watches the recording and the flagged moments and decides.
 * Flags never fail anyone on their own (AI-05).
 */
export const adminInterviewRoutes: FastifyPluginAsyncZod<AdminInterviewRoutesOptions> = async (
  app,
  { requireUser, requireAdmin, interviewStore: store, recordingFiles, snapshotFiles }
) => {
  const preHandler = [requireUser, requireAdmin]
  const doc = { tags: ["admin"], security: [{ bearer: [] }] }
  const unavailable = { error: "interviews_not_configured" }

  async function review(row: InterviewRow): Promise<z.infer<typeof ReviewInterview>> {
    const [candidate, events, recording] = await Promise.all([
      store!.person(row.candidate_id),
      store!.proctoringEvents(row.id),
      recordingView(row, recordingFiles),
    ])
    return {
      ...base(row),
      candidate,
      status: row.status,
      startedAt: row.started_at,
      transcript: parseTranscript(row.transcript),
      recording,
      proctoring: await integrityView(row, events, snapshotFiles),
      reviewNote: row.integrity_review_note,
    }
  }

  app.get(
    "/admin/interviews",
    {
      preHandler,
      schema: {
        ...doc,
        summary:
          "Proctored interviews that need review (oldest first), or reviewed ones (newest first)",
        querystring: z.object({ state: z.enum(["to_review", "reviewed"]).default("to_review") }),
        response: {
          200: z.object({
            interviews: z.array(QueueInterview),
            counts: z.object({ to_review: z.number(), reviewed: z.number() }),
          }),
          403: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const [rows, counts] = await Promise.all([
        store.reviewQueue(request.query.state, 200),
        store.reviewCounts(),
      ])
      return {
        interviews: rows.map((row) => ({
          ...base(row),
          candidate: row.candidate,
          flags: row.flags,
        })),
        counts,
      }
    }
  )

  app.get(
    "/admin/interviews/:id",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "A proctored interview to review: recording, flagged moments and transcript",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({ interview: ReviewInterview }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const row = await store.get(request.params.id)
      if (!row || row.integrity === null) return reply.code(404).send({ error: "not_found" })
      return { interview: await review(row) }
    }
  )

  app.post(
    "/admin/interviews/:id/review",
    {
      preHandler,
      config: { sendsEmail: true },
      schema: {
        ...doc,
        summary:
          "Clear the flags (the badge stands) or uphold them with a note for the candidate (no badge, not shared)",
        params: z.object({ id: z.uuid() }),
        body: ReviewInput,
        response: {
          200: z.object({ interview: ReviewInterview }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const { decision, note } = request.body
      const row = await store.reviewIntegrity(request.params.id, {
        decision,
        note: note || null,
        by: request.user!.id,
      })
      if (!row) return reply.code(404).send({ error: "not_found" })
      request.log.info({ interviewId: row.id, decision }, "interview integrity reviewed")
      return { interview: await review(row) }
    }
  )
}

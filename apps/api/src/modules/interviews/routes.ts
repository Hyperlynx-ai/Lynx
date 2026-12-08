import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto"

import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import {
  INTERVIEW_MINUTES,
  InterviewFinishedInput,
  InterviewKind,
  InterviewPlan,
  InterviewSharingInput,
  InterviewStatus,
  InterviewTrack,
  isRecorded,
  PlannedQuestion,
  RecordingStatus,
  RecordingUploadInput,
  Scorecard,
  ScoreStatus,
  StartInterviewInput,
  TranscriptEntry,
  verifiedUntil,
} from "../../shared/interviews.js"
import { type AiClient, AiError } from "../ai/client.js"
import type { LiveKitGateway } from "./livekit.js"
import {
  expireRecordings,
  type RecordingFiles,
  recordingPath,
  recordingStatus,
  RecordingView,
  recordingView,
} from "./recordings.js"
import {
  enoughToScore,
  parseTranscript,
  SCORABLE,
  scoreRequest,
  ScoreReply,
  SCORING_STALE_MS,
  toScorecard,
} from "./scoring.js"
import { InterviewLimitError, type InterviewRow, type InterviewStore } from "./store.js"

const ErrorResponse = z.object({ error: z.string() })

/**
 * Wording version of the interview consent text (5.2; 2026-12-07.2 adds the
 * question plan, 5.3; 2026-12-08.1 adds the recording of verification
 * interviews, 5.5).
 */
export const INTERVIEW_CONSENT_VERSION = "2026-12-08.1"

const Interview = z.object({
  id: z.string(),
  kind: InterviewKind,
  track: InterviewTrack,
  status: InterviewStatus,
  shareResults: z.boolean(),
  shareRecording: z.boolean(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  durationS: z.number().nullable(),
  createdAt: z.string(),
  /** Scoring (5.4): null until the candidate first opens the ended interview. */
  scoreStatus: ScoreStatus.nullable(),
  score: z.number().nullable(),
  /** When "Lynx Verified" from this interview ends, or null if it doesn't give it. */
  verifiedUntil: z.string().nullable(),
  /** The recording (5.5): null when none was made. */
  recordingStatus: RecordingStatus.nullable(),
})

const parseScorecard = (raw: unknown) =>
  Scorecard.nullable()
    .catch(null)
    .parse(raw ?? null)

const verifiedFrom = (row: InterviewRow, now = Date.now()) =>
  verifiedUntil(
    {
      kind: row.kind,
      status: row.status,
      score: row.score_status === "done" ? row.score : null,
      endedAt: row.ended_at,
    },
    now
  )

const toInterview = (row: InterviewRow): z.infer<typeof Interview> => ({
  id: row.id,
  kind: row.kind,
  track: InterviewTrack.parse(row.track),
  status: row.status,
  shareResults: row.share_results,
  shareRecording: row.share_recording,
  startedAt: row.started_at,
  endedAt: row.ended_at,
  durationS: row.duration_s,
  createdAt: row.created_at,
  scoreStatus: row.score_status,
  score: row.score_status === "done" ? row.score : null,
  verifiedUntil: verifiedFrom(row)?.toISOString() ?? null,
  recordingStatus: recordingStatus(row),
})

/** The candidate's current "Lynx Verified" interview, if any (newest first in `rows`). */
export function currentVerification(rows: InterviewRow[], now = Date.now()) {
  for (const row of rows) {
    const until = verifiedFrom(row, now)
    if (until) return { interviewId: row.id, score: row.score!, until: until.toISOString() }
  }
  return null
}

const Verified = z.object({ interviewId: z.string(), score: z.number(), until: z.string() })

const InterviewDetail = Interview.extend({
  transcript: z.array(TranscriptEntry),
  scorecard: Scorecard.nullable(),
  recording: RecordingView.nullable(),
})

const detail = async (
  row: InterviewRow,
  files: RecordingFiles | undefined
): Promise<z.infer<typeof InterviewDetail>> => ({
  ...toInterview(row),
  transcript: parseTranscript(row.transcript),
  scorecard: row.score_status === "done" ? parseScorecard(row.scorecard) : null,
  recording: await recordingView(row, files),
})

/** SHA-256 (hex) of an interview's agent key. */
export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex")

/** The candidate's LiveKit identity: the only participant the agent listens to. */
export const candidateIdentity = (userId: string) => `candidate-${userId}`

const LIMIT_REPLIES = {
  not_a_candidate: 403,
  interview_in_progress: 409,
  practice_limit: 429,
  verification_wait: 409,
  not_available: 422,
} as const

type InterviewRoutesOptions = {
  requireUser: preHandlerHookHandler
  requireCandidate: preHandlerHookHandler
  interviewStore: InterviewStore | undefined
  liveKit: LiveKitGateway | undefined
  /** For the interview plan (5.3). */
  aiClient?: AiClient | undefined
  /** Where the agent reports back: this API's public address. */
  callbackUrl: string
  /** Recording files in Storage (5.5). */
  recordingFiles?: RecordingFiles | undefined
  /** Vercel Cron's secret for the daily clean-up (CRON_SECRET). */
  cronSecret?: string | undefined
}

/** services/ai's answer to POST /v1/interviews/plan (snake_case). */
const PlanReply = z.object({
  plan: z.object({
    field_of_work: z.string(),
    level: InterviewPlan.shape.level,
    strengths: z.array(z.string()),
    gaps: z.array(z.string()),
    claims: z.array(z.string()),
    questions: z.array(PlannedQuestion),
  }),
})

const AI_ERROR_REPLIES = { capped: 429, not_configured: 503, failed: 502 } as const

/**
 * Starting interviews and the agent's reports (chunk 5.1, ADR 0013).
 * Candidate routes use the login token; agent routes use the per-interview
 * key that only the agent received (in the dispatch metadata).
 */
export const interviewRoutes: FastifyPluginAsyncZod<InterviewRoutesOptions> = async (
  app,
  {
    requireUser,
    requireCandidate,
    interviewStore: store,
    liveKit,
    aiClient,
    callbackUrl,
    recordingFiles: files,
    cronSecret,
  }
) => {
  const candidate = [requireUser, requireCandidate]
  const doc = { tags: ["candidate"], security: [{ bearer: [] }] }
  const agentDoc = { tags: ["interview-agent"], security: [{ bearer: [] }] }

  app.post(
    "/me/interviews",
    {
      preHandler: candidate,
      schema: {
        ...doc,
        summary: "Start an interview: creates it, sends Lynx to the room and returns a join token",
        body: StartInterviewInput,
        response: {
          201: z.object({
            interview: Interview,
            connection: z.object({ serverUrl: z.string(), token: z.string() }),
          }),
          403: ErrorResponse,
          409: ErrorResponse,
          422: ErrorResponse,
          429: ErrorResponse,
          502: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store || !liveKit) return reply.code(503).send({ error: "interviews_not_configured" })
      const userId = request.user!.id
      const body = request.body
      const practice = body.kind === "practice"
      const key = randomBytes(32).toString("base64url")
      const room = `interview-${randomUUID()}`

      let id: string
      try {
        id = await store.create({
          userId,
          kind: body.kind,
          track: body.track,
          room,
          keyHash: hashKey(key),
          shareResults: !practice && body.shareResults,
          // Sharing the recording goes with sharing the results.
          shareRecording: !practice && body.shareResults && body.shareRecording,
        })
      } catch (error) {
        if (!(error instanceof InterviewLimitError)) throw error
        return reply.code(LIMIT_REPLIES[error.reason]).send({ error: error.reason })
      }

      await store.recordConsents(
        userId,
        practice
          ? { interview: true }
          : {
              interview: true,
              // Recorded verification interviews (5.5): part of the consent, not optional.
              ...(isRecorded(body.kind) ? { interview_recording: true } : {}),
              interview_share_results: body.shareResults,
              interview_share_recording: body.shareResults && body.shareRecording,
            },
        INTERVIEW_CONSENT_VERSION
      )

      try {
        await liveKit.dispatchAgent(
          room,
          JSON.stringify({ interview_id: id, api_url: callbackUrl, key })
        )
        const name = (await store.firstName(userId)) ?? "Candidate"
        const token = await liveKit.candidateToken(room, candidateIdentity(userId), name)
        const row = await store.get(id)
        return reply.code(201).send({
          interview: toInterview(row!),
          connection: { serverUrl: liveKit.serverUrl, token },
        })
      } catch (error) {
        request.log.error({ err: error, interviewId: id }, "interview dispatch failed")
        await store.markFailed(id, "dispatch_failed")
        return reply.code(502).send({ error: "livekit_unavailable" })
      }
    }
  )

  app.get(
    "/me/interviews",
    {
      preHandler: candidate,
      schema: {
        ...doc,
        summary: "The candidate's interviews, newest first",
        response: {
          200: z.object({ interviews: z.array(Interview), verified: Verified.nullable() }),
          403: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send({ error: "interviews_not_configured" })
      const rows = await store.listForCandidate(request.user!.id)
      return { interviews: rows.map(toInterview), verified: currentVerification(rows) }
    }
  )

  app.get(
    "/me/interviews/:id",
    {
      preHandler: candidate,
      schema: {
        ...doc,
        summary: "One of the candidate's interviews, with its transcript and scorecard",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({ interview: InterviewDetail }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send({ error: "interviews_not_configured" })
      const row = await store.get(request.params.id)
      if (!row || row.candidate_id !== request.user!.id) {
        return reply.code(404).send({ error: "not_found" })
      }
      return { interview: await detail(row, files) }
    }
  )

  app.post(
    "/me/interviews/:id/score",
    {
      preHandler: candidate,
      schema: {
        ...doc,
        summary:
          "Score an ended interview (5.4). Runs once; the page calls it when the candidate opens the interview",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({ interview: InterviewDetail }),
          403: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          429: ErrorResponse,
          502: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send({ error: "interviews_not_configured" })
      const userId = request.user!.id
      const row = await store.get(request.params.id)
      if (!row || row.candidate_id !== userId) return reply.code(404).send({ error: "not_found" })
      if (!(SCORABLE as readonly string[]).includes(row.status)) {
        return reply.code(409).send({ error: "not_scorable" })
      }
      if (row.score_status === "done" || row.score_status === "skipped") {
        return { interview: await detail(row, files) }
      }
      if (!aiClient) return reply.code(503).send({ error: "ai_not_configured" })

      const staleBefore = new Date(Date.now() - SCORING_STALE_MS).toISOString()
      if (!(await store.claimScoring(row.id, staleBefore))) {
        return reply.code(409).send({ error: "scoring_in_progress" })
      }
      const transcript = parseTranscript(row.transcript)
      // Too little said: no AI call, and no score.
      if (!enoughToScore(transcript)) {
        return {
          interview: await detail((await store.saveScore(row.id, { status: "skipped" }))!, files),
        }
      }

      let saved: InterviewRow | null
      try {
        const answer = await aiClient.call(
          "interview_score",
          "/v1/interviews/score",
          scoreRequest(row, transcript, await store.plan(row.id)),
          userId,
          ScoreReply
        )
        const card = toScorecard(InterviewTrack.parse(row.track), answer)
        saved = await store.saveScore(
          row.id,
          card ? { status: "done", score: card.overall, scorecard: card } : { status: "skipped" }
        )
      } catch (error) {
        await store.saveScore(row.id, { status: "failed" })
        if (error instanceof AiError) {
          if (error.code === "capped") return reply.code(429).send({ error: "daily_limit" })
          if (error.code === "not_configured") {
            return reply.code(503).send({ error: "ai_not_configured" })
          }
          request.log.warn({ interviewId: row.id }, "interview scoring failed")
          return reply.code(502).send({ error: "scoring_failed" })
        }
        if (error instanceof z.ZodError) {
          request.log.warn({ interviewId: row.id }, "interview scorecard didn't fit")
          return reply.code(502).send({ error: "scoring_failed" })
        }
        throw error
      }
      return { interview: await detail(saved!, files) }
    }
  )

  // Recordings (5.5) ---------------------------------------------------------

  app.post(
    "/me/interviews/:id/recording",
    {
      preHandler: candidate,
      schema: {
        ...doc,
        summary:
          "A signed link to upload the interview's recording to (5.5); the browser uploads to Storage directly",
        params: z.object({ id: z.uuid() }),
        body: RecordingUploadInput,
        response: {
          200: z.object({ uploadUrl: z.string() }),
          403: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store || !files) return reply.code(503).send({ error: "recordings_not_configured" })
      const row = await store.get(request.params.id)
      if (!row || row.candidate_id !== request.user!.id) {
        return reply.code(404).send({ error: "not_found" })
      }
      if (!isRecorded(row.kind)) return reply.code(409).send({ error: "not_recorded" })
      if (row.status === "created" || row.status === "no_show") {
        return reply.code(409).send({ error: "not_started" })
      }
      const path = recordingPath(row, request.body.mediaType)
      const upload = { path, mediaType: request.body.mediaType, bytes: request.body.bytes }
      if (!(await store.requestRecording(row.id, upload))) {
        return reply.code(409).send({ error: "recording_saved" })
      }
      return { uploadUrl: await files.uploadUrl(path) }
    }
  )

  app.post(
    "/me/interviews/:id/recording/saved",
    {
      preHandler: candidate,
      schema: {
        ...doc,
        summary: "The browser finished uploading the recording: checks the file and keeps it (5.5)",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({ interview: InterviewDetail }),
          403: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store || !files) return reply.code(503).send({ error: "recordings_not_configured" })
      const row = await store.get(request.params.id)
      if (!row || row.candidate_id !== request.user!.id) {
        return reply.code(404).send({ error: "not_found" })
      }
      if (row.recording_status === "ready") return { interview: await detail(row, files) }
      if (row.recording_status !== "uploading" || !row.recording_path) {
        return reply.code(409).send({ error: "no_upload" })
      }
      const bytes = await files.size(row.recording_path)
      if (bytes === null) return reply.code(409).send({ error: "recording_missing" })
      const saved = await store.saveRecording(row.id, { status: "ready", bytes })
      return { interview: await detail(saved!, files) }
    }
  )

  app.patch(
    "/me/interviews/:id/sharing",
    {
      preHandler: candidate,
      schema: {
        ...doc,
        summary:
          "Change whether recruiters see a verification interview's results and recording (5.5)",
        params: z.object({ id: z.uuid() }),
        body: InterviewSharingInput,
        response: {
          200: z.object({ interview: InterviewDetail }),
          403: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send({ error: "interviews_not_configured" })
      const userId = request.user!.id
      const row = await store.get(request.params.id)
      if (!row || row.candidate_id !== userId) return reply.code(404).send({ error: "not_found" })
      if (row.kind !== "verification") return reply.code(409).send({ error: "not_shareable" })
      const shareResults = request.body.shareResults ?? row.share_results
      // The recording is only shared alongside the results.
      const shareRecording = shareResults && (request.body.shareRecording ?? row.share_recording)
      const changed: Record<string, boolean> = {}
      if (shareResults !== row.share_results) changed.interview_share_results = shareResults
      if (shareRecording !== row.share_recording) {
        changed.interview_share_recording = shareRecording
      }
      if (!Object.keys(changed).length) return { interview: await detail(row, files) }
      const saved = await store.setSharing(row.id, { shareResults, shareRecording })
      await store.recordConsents(userId, changed, INTERVIEW_CONSENT_VERSION)
      return { interview: await detail(saved!, files) }
    }
  )

  app.get(
    "/cron/recordings",
    {
      schema: {
        tags: ["jobs"],
        summary: `Daily (Vercel Cron): deletes interview recordings past their retention (5.5)`,
        response: {
          200: z.object({ deleted: z.number() }),
          401: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!cronSecret || !store || !files) {
        return reply.code(503).send({ error: "cron_not_configured" })
      }
      const given = Buffer.from(request.headers.authorization ?? "")
      const expected = Buffer.from(`Bearer ${cronSecret}`)
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        return reply.code(401).send({ error: "unauthorized" })
      }
      const deleted = await expireRecordings(store, files)
      request.log.info({ deleted }, "interview recordings expired")
      return { deleted }
    }
  )

  // The agent's routes -------------------------------------------------------

  /** Checks the interview's key; replies 401 or 404 and returns null if it isn't valid. */
  async function interviewForAgent(request: FastifyRequest, reply: FastifyReply, id: string) {
    if (!store) {
      void reply.code(503).send({ error: "interviews_not_configured" })
      return null
    }
    const header = request.headers.authorization ?? ""
    const key = header.startsWith("Bearer ") ? header.slice(7).trim() : ""
    const expected = key ? await store.keyHash(id) : null
    const given = Buffer.from(hashKey(key), "hex")
    if (!expected || !timingSafeEqual(given, Buffer.from(expected, "hex"))) {
      void reply.code(401).send({ error: "unauthorized" })
      return null
    }
    const row = await store.get(id)
    if (!row) {
      void reply.code(404).send({ error: "not_found" })
      return null
    }
    return { row, store }
  }

  const agentParams = z.object({ id: z.uuid() })

  app.get(
    "/agent/interviews/:id/context",
    {
      schema: {
        ...agentDoc,
        summary: "What the agent needs to run the interview (with the interview's key)",
        params: agentParams,
        response: {
          200: z.object({
            kind: InterviewKind,
            track: InterviewTrack,
            firstName: z.string().nullable(),
            minutes: z.number(),
            candidateIdentity: z.string(),
          }),
          401: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await interviewForAgent(request, reply, request.params.id)
      if (!ctx) return reply
      const { row } = ctx
      if (row.status !== "created" && row.status !== "live") {
        return reply.code(409).send({ error: "interview_over" })
      }
      return {
        kind: row.kind,
        track: InterviewTrack.parse(row.track),
        firstName: await ctx.store.firstName(row.candidate_id),
        minutes: INTERVIEW_MINUTES,
        candidateIdentity: candidateIdentity(row.candidate_id),
      }
    }
  )

  app.get(
    "/agent/interviews/:id/plan",
    {
      schema: {
        ...agentDoc,
        summary: "The questions for this interview, from the candidate's profile and CV (5.3)",
        description:
          "Calls services/ai once (logged in ai_calls, counted against the candidate's daily cap). " +
          "The agent uses its own plan when this fails.",
        params: agentParams,
        response: {
          200: z.object({ plan: InterviewPlan }),
          401: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          429: ErrorResponse,
          502: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await interviewForAgent(request, reply, request.params.id)
      if (!ctx) return reply
      const { row } = ctx
      if (row.status !== "created" && row.status !== "live") {
        return reply.code(409).send({ error: "interview_over" })
      }
      if (!aiClient) return reply.code(503).send({ error: "ai_not_configured" })
      try {
        const { plan } = await aiClient.call(
          "interview_plan",
          "/v1/interviews/plan",
          {
            track: row.track,
            kind: row.kind,
            candidate: await ctx.store.background(row.candidate_id),
          },
          row.candidate_id,
          PlanReply
        )
        return {
          plan: InterviewPlan.parse({
            fieldOfWork: plan.field_of_work,
            level: plan.level,
            strengths: plan.strengths,
            gaps: plan.gaps,
            claims: plan.claims,
            questions: plan.questions,
          }),
        }
      } catch (error) {
        if (error instanceof AiError) {
          return reply.code(AI_ERROR_REPLIES[error.code]).send({ error: `plan_${error.code}` })
        }
        if (error instanceof z.ZodError) {
          request.log.warn({ interviewId: row.id }, "interview plan didn't fit the schema")
          return reply.code(502).send({ error: "plan_invalid" })
        }
        throw error
      }
    }
  )

  app.post(
    "/agent/interviews/:id/started",
    {
      schema: {
        ...agentDoc,
        summary: "The candidate joined and the interview began",
        params: agentParams,
        body: z.object({ model: z.string().min(1).max(120) }),
        response: {
          204: z.null(),
          401: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await interviewForAgent(request, reply, request.params.id)
      if (!ctx) return reply
      if (!(await ctx.store.markStarted(ctx.row.id, request.body.model))) {
        return reply.code(409).send({ error: "not_waiting" })
      }
      return reply.code(204).send(null)
    }
  )

  app.post(
    "/agent/interviews/:id/finished",
    {
      schema: {
        ...agentDoc,
        summary: "The interview ended: outcome and transcript",
        params: agentParams,
        body: InterviewFinishedInput,
        response: {
          204: z.null(),
          401: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await interviewForAgent(request, reply, request.params.id)
      if (!ctx) return reply
      const report = request.body
      const row = await ctx.store.finish(ctx.row.id, report)
      if (!row) return reply.code(409).send({ error: "interview_over" })
      // Policy AI-07: every AI call is logged, without personal data.
      if (row.started_at) {
        await ctx.store.logAiCall({
          userId: row.candidate_id,
          model: row.model,
          status: report.status === "failed" ? "error" : "ok",
          latencyMs: report.durationS * 1000,
          errorCode: report.status === "failed" ? report.reason || "failed" : null,
        })
      }
      request.log.info(
        { interviewId: row.id, status: report.status, turns: report.transcript.length },
        "interview finished"
      )
      return reply.code(204).send(null)
    }
  )
}

/** This API's public address, for the agent's reports (ADR 0013). */
export function interviewCallbackUrl(env: {
  INTERVIEW_CALLBACK_URL?: string | undefined
  VERCEL_ENV?: string | undefined
  VERCEL_URL?: string | undefined
  VERCEL_PROJECT_PRODUCTION_URL?: string | undefined
  API_PORT: number
}): string {
  if (env.INTERVIEW_CALLBACK_URL) return env.INTERVIEW_CALLBACK_URL.replace(/\/+$/, "")
  if (env.VERCEL_ENV === "production" && env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`
  }
  if (env.VERCEL_URL) return `https://${env.VERCEL_URL}`
  return `http://localhost:${env.API_PORT}`
}

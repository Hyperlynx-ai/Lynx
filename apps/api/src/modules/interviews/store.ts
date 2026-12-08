import type { SupabaseClient } from "@supabase/supabase-js"

import type {
  InterviewFinishedInput,
  InterviewStatus,
  RecordingMediaType,
  RecordingStatus,
  Scorecard,
  ScoreStatus,
} from "../../shared/interviews.js"
import { type Background, PLAN_FACT_CATEGORIES, toBackground } from "./background.js"

/** Refusals from public.interview_create, by their message. */
export class InterviewLimitError extends Error {
  constructor(
    readonly reason:
      | "not_a_candidate"
      | "interview_in_progress"
      | "practice_limit"
      | "verification_wait"
      | "not_available"
  ) {
    super(reason)
  }
}

const REASONS = [
  "not_a_candidate",
  "interview_in_progress",
  "practice_limit",
  "verification_wait",
  "not_available",
] as const

/** One row of public.interviews, without the agent key's hash. */
export type InterviewRow = {
  id: string
  candidate_id: string
  kind: "practice" | "verification" | "job"
  track: string
  status: InterviewStatus
  room_name: string
  share_results: boolean
  share_recording: boolean
  model: string | null
  started_at: string | null
  ended_at: string | null
  duration_s: number | null
  end_reason: string | null
  transcript: { role: string; text: string; at: number }[]
  created_at: string
  /** The scorecard (5.4): see scoring.ts. */
  score_status: ScoreStatus | null
  scoring_started_at: string | null
  score: number | null
  scorecard: unknown
  scored_at: string | null
  /** The recording (5.5): see recordings.ts. */
  recording_status: RecordingStatus | null
  recording_path: string | null
  recording_media_type: string | null
  recording_bytes: number | null
  recording_requested_at: string | null
  recording_saved_at: string | null
}

/** What scoring stores: a scorecard, or why there is none. */
export type ScoreUpdate =
  { status: "done"; score: number; scorecard: Scorecard } | { status: "failed" | "skipped" }

/** What happens to a recording after the browser asked to upload it. */
export type RecordingUpdate =
  { status: "ready"; bytes: number } | { status: "failed" } | { status: "deleted" }

export type NewInterview = {
  userId: string
  kind: "practice" | "verification"
  track: string
  room: string
  keyHash: string
  shareResults: boolean
  shareRecording: boolean
}

/**
 * Interviews (Phase 5, ADR 0013). Uses the service role: candidate routes pass
 * the caller's id, agent routes have checked the interview's key first.
 */
export interface InterviewStore {
  /** Throws InterviewLimitError. Returns the new interview's id. */
  create(input: NewInterview): Promise<string>
  /** Records what the candidate agreed to (policy PRIV-03). */
  recordConsents(userId: string, kinds: Record<string, boolean>, textVersion: string): Promise<void>
  get(id: string): Promise<InterviewRow | null>
  /** The interview's key hash, for the agent routes. */
  keyHash(id: string): Promise<string | null>
  listForCandidate(userId: string): Promise<InterviewRow[]>
  firstName(userId: string): Promise<string | null>
  /** What the interview planner may know about the candidate (5.3). */
  background(userId: string): Promise<Background>
  /** created -> live. Returns false if it wasn't waiting to start. */
  markStarted(id: string, model: string): Promise<boolean>
  /** created/live -> the reported end. Returns the row, or null if it had already ended. */
  finish(id: string, report: InterviewFinishedInput): Promise<InterviewRow | null>
  markFailed(id: string, reason: string): Promise<void>
  /** The plan the agent used (5.3), for the scorecard. */
  plan(id: string): Promise<unknown>
  /**
   * Marks an ended interview as being scored, unless it is already scored or
   * another request started scoring it after `staleBefore`. Returns whether
   * this request may score it.
   */
  claimScoring(id: string, staleBefore: string): Promise<boolean>
  saveScore(id: string, update: ScoreUpdate): Promise<InterviewRow | null>
  /** A candidate's scored verification interviews they share with recruiters, newest first. */
  sharedVerifications(candidateId: string): Promise<InterviewRow[]>
  /**
   * Marks a recording as uploading to `path`, unless it is already saved or
   * deleted. Returns whether the upload may go ahead.
   */
  requestRecording(
    id: string,
    upload: { path: string; mediaType: RecordingMediaType; bytes: number }
  ): Promise<boolean>
  saveRecording(id: string, update: RecordingUpdate): Promise<InterviewRow | null>
  /** Recordings (and unfinished uploads) made before `before`, oldest first. */
  recordingsToExpire(before: string, limit: number): Promise<{ id: string; path: string | null }[]>
  /** The candidate's sharing choices for a verification interview. */
  setSharing(
    id: string,
    sharing: { shareResults: boolean; shareRecording: boolean }
  ): Promise<InterviewRow | null>
  /** One ai_calls row per interview (policy AI-07): no transcript, only the facts. */
  logAiCall(row: {
    userId: string
    model: string | null
    status: "ok" | "error"
    latencyMs: number
    errorCode: string | null
  }): Promise<void>
}

const COLUMNS =
  "id, candidate_id, kind, track, status, room_name, share_results, share_recording, model," +
  " started_at, ended_at, duration_s, end_reason, transcript, created_at," +
  " score_status, scoring_started_at, score, scorecard, scored_at," +
  " recording_status, recording_path, recording_media_type, recording_bytes," +
  " recording_requested_at, recording_saved_at"

export function createSupabaseInterviewStore(db: SupabaseClient): InterviewStore {
  return {
    async create(input) {
      const { data, error } = await db.rpc("interview_create", {
        p_user: input.userId,
        p_kind: input.kind,
        p_track: input.track,
        p_room: input.room,
        p_key_hash: input.keyHash,
        p_share_results: input.shareResults,
        p_share_recording: input.shareRecording,
      })
      if (error) {
        const reason = REASONS.find((r) => error.message === r)
        if (reason) throw new InterviewLimitError(reason)
        throw error
      }
      return String(data)
    },
    async recordConsents(userId, kinds, textVersion) {
      const rows = Object.entries(kinds).map(([kind, granted]) => ({
        user_id: userId,
        kind,
        granted,
        text_version: textVersion,
      }))
      if (!rows.length) return
      const { error } = await db.from("consents").insert(rows)
      if (error) throw error
    },
    async get(id) {
      const { data, error } = await db.from("interviews").select(COLUMNS).eq("id", id).maybeSingle()
      if (error) throw error
      return (data as unknown as InterviewRow | null) ?? null
    },
    async keyHash(id) {
      const { data, error } = await db
        .from("interviews")
        .select("agent_key_hash")
        .eq("id", id)
        .maybeSingle()
      if (error) throw error
      return (data as { agent_key_hash: string } | null)?.agent_key_hash ?? null
    },
    async listForCandidate(userId) {
      const { data, error } = await db
        .from("interviews")
        .select(COLUMNS)
        .eq("candidate_id", userId)
        .order("created_at", { ascending: false })
        .limit(100)
      if (error) throw error
      return (data ?? []) as unknown as InterviewRow[]
    },
    async firstName(userId) {
      const { data, error } = await db
        .from("profiles")
        .select("full_name")
        .eq("id", userId)
        .maybeSingle()
      if (error) throw error
      const full = (data as { full_name: string | null } | null)?.full_name?.trim()
      return full ? (full.split(/\s+/)[0] ?? null) : null
    },
    async background(userId) {
      const [profile, facts] = await Promise.all([
        db
          .from("candidates")
          .select(
            "target_roles, countries, experience_level, education_level, pathways, matching_cv_version_id"
          )
          .eq("user_id", userId)
          .maybeSingle(),
        db
          .from("lynx_facts")
          .select("text")
          .eq("user_id", userId)
          .in("category", [...PLAN_FACT_CATEGORIES])
          .order("updated_at", { ascending: false })
          .limit(20),
      ])
      if (profile.error) throw profile.error
      if (facts.error) throw facts.error
      const candidate = profile.data as
        (Parameters<typeof toBackground>[0] & { matching_cv_version_id: string | null }) | null
      // The CV chosen for matching, else the newest parsed one.
      const versions = db
        .from("cv_versions")
        .select("data, cvs!inner(status)")
        .eq("user_id", userId)
      const cv = await (
        candidate?.matching_cv_version_id
          ? versions.eq("id", candidate.matching_cv_version_id)
          : versions.eq("cvs.status", "parsed").order("created_at", { ascending: false })
      )
        .limit(1)
        .maybeSingle()
      if (cv.error) throw cv.error
      return toBackground(
        candidate,
        (cv.data as { data: Record<string, unknown> } | null)?.data ?? null,
        ((facts.data ?? []) as { text: string }[]).map((f) => f.text)
      )
    },
    async markStarted(id, model) {
      const { data, error } = await db
        .from("interviews")
        .update({ status: "live", started_at: new Date().toISOString(), model })
        .eq("id", id)
        .eq("status", "created")
        .select("id")
      if (error) throw error
      return (data ?? []).length > 0
    },
    async finish(id, report) {
      const { data, error } = await db
        .from("interviews")
        .update({
          status: report.status,
          ended_at: new Date().toISOString(),
          duration_s: report.durationS,
          end_reason: report.reason || null,
          transcript: report.transcript,
          plan: report.plan ?? null,
        })
        .eq("id", id)
        .in("status", ["created", "live"])
        .select(COLUMNS)
        .maybeSingle()
      if (error) throw error
      return (data as unknown as InterviewRow | null) ?? null
    },
    async markFailed(id, reason) {
      const { error } = await db
        .from("interviews")
        .update({ status: "failed", ended_at: new Date().toISOString(), end_reason: reason })
        .eq("id", id)
        .in("status", ["created", "live"])
      if (error) throw error
    },
    async plan(id) {
      const { data, error } = await db.from("interviews").select("plan").eq("id", id).maybeSingle()
      if (error) throw error
      return (data as { plan: unknown } | null)?.plan ?? null
    },
    async claimScoring(id, staleBefore) {
      const { data, error } = await db
        .from("interviews")
        .update({ score_status: "scoring", scoring_started_at: new Date().toISOString() })
        .eq("id", id)
        .in("status", ["completed", "abandoned"])
        .or(
          "score_status.is.null,score_status.eq.failed," +
            `and(score_status.eq.scoring,scoring_started_at.lt.${staleBefore})`
        )
        .select("id")
      if (error) throw error
      return (data ?? []).length > 0
    },
    async saveScore(id, update) {
      const done = update.status === "done"
      const { data, error } = await db
        .from("interviews")
        .update({
          score_status: update.status,
          score: done ? update.score : null,
          scorecard: done ? update.scorecard : null,
          scored_at: done ? new Date().toISOString() : null,
        })
        .eq("id", id)
        .select(COLUMNS)
        .maybeSingle()
      if (error) throw error
      return (data as unknown as InterviewRow | null) ?? null
    },
    async sharedVerifications(candidateId) {
      const { data, error } = await db
        .from("interviews")
        .select(COLUMNS)
        .eq("candidate_id", candidateId)
        .eq("kind", "verification")
        .eq("status", "completed")
        .eq("score_status", "done")
        .eq("share_results", true)
        .order("ended_at", { ascending: false })
        .limit(5)
      if (error) throw error
      return (data ?? []) as unknown as InterviewRow[]
    },
    async requestRecording(id, upload) {
      const { data, error } = await db
        .from("interviews")
        .update({
          recording_status: "uploading",
          recording_path: upload.path,
          recording_media_type: upload.mediaType,
          recording_bytes: upload.bytes,
          recording_requested_at: new Date().toISOString(),
          recording_saved_at: null,
        })
        .eq("id", id)
        .or("recording_status.is.null,recording_status.in.(uploading,failed)")
        .select("id")
      if (error) throw error
      return (data ?? []).length > 0
    },
    async saveRecording(id, update) {
      const { data, error } = await db
        .from("interviews")
        .update(
          update.status === "ready"
            ? {
                recording_status: "ready",
                recording_bytes: update.bytes,
                recording_saved_at: new Date().toISOString(),
              }
            : { recording_status: update.status }
        )
        .eq("id", id)
        .select(COLUMNS)
        .maybeSingle()
      if (error) throw error
      return (data as unknown as InterviewRow | null) ?? null
    },
    async recordingsToExpire(before, limit) {
      // Saved ones by when they were saved, unfinished ones by when they were asked for.
      const { data, error } = await db
        .from("interviews")
        .select("id, recording_path, recording_saved_at, recording_requested_at")
        .in("recording_status", ["uploading", "ready", "failed"])
        .or(
          `recording_saved_at.lt.${before},` +
            `and(recording_saved_at.is.null,recording_requested_at.lt.${before})`
        )
        .order("recording_requested_at", { ascending: true })
        .limit(limit)
      if (error) throw error
      return ((data ?? []) as { id: string; recording_path: string | null }[]).map((r) => ({
        id: r.id,
        path: r.recording_path,
      }))
    },
    async setSharing(id, sharing) {
      const { data, error } = await db
        .from("interviews")
        .update({ share_results: sharing.shareResults, share_recording: sharing.shareRecording })
        .eq("id", id)
        .eq("kind", "verification")
        .select(COLUMNS)
        .maybeSingle()
      if (error) throw error
      return (data as unknown as InterviewRow | null) ?? null
    },
    async logAiCall(row) {
      const { error } = await db.from("ai_calls").insert({
        user_id: row.userId,
        task: "interview_realtime",
        status: row.status,
        model: row.model,
        latency_ms: row.latencyMs,
        error_code: row.errorCode,
      })
      if (error) throw error
    },
  }
}

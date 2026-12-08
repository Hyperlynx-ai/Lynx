/**
 * In-memory interviews and a fake LiveKit for API tests. The limits themselves
 * live in public.interview_create (covered by pgTAP); `limit` lets a test make
 * the next start fail with a given reason. Never imported by app code.
 */
import { toBackground } from "../modules/interviews/background.js"
import type { LiveKitGateway } from "../modules/interviews/livekit.js"
import type { RecordingFiles } from "../modules/interviews/recordings.js"
import {
  InterviewLimitError,
  type InterviewRow,
  type InterviewStore,
} from "../modules/interviews/store.js"

export function memoryInterviews(names: Record<string, string> = {}) {
  const rows = new Map<string, InterviewRow & { key_hash: string }>()
  const consents: { userId: string; kind: string; granted: boolean; version: string }[] = []
  const aiCalls: Record<string, unknown>[] = []
  const state = { limit: null as InterviewLimitError["reason"] | null }
  let n = 0
  const uuid = () => `00000000-0000-4000-8d00-${String(++n).padStart(12, "0")}`

  const store: InterviewStore = {
    async create(input) {
      if (state.limit) throw new InterviewLimitError(state.limit)
      const id = uuid()
      rows.set(id, {
        id,
        candidate_id: input.userId,
        kind: input.kind,
        track: input.track,
        status: "created",
        room_name: input.room,
        key_hash: input.keyHash,
        share_results: input.shareResults,
        share_recording: input.shareRecording,
        model: null,
        started_at: null,
        ended_at: null,
        duration_s: null,
        end_reason: null,
        transcript: [],
        created_at: new Date().toISOString(),
        score_status: null,
        scoring_started_at: null,
        score: null,
        scorecard: null,
        scored_at: null,
        recording_status: null,
        recording_path: null,
        recording_media_type: null,
        recording_bytes: null,
        recording_requested_at: null,
        recording_saved_at: null,
      })
      return id
    },
    async recordConsents(userId, kinds, version) {
      for (const [kind, granted] of Object.entries(kinds)) {
        consents.push({ userId, kind, granted, version })
      }
    },
    async get(id) {
      const row = rows.get(id)
      if (!row) return null
      const { key_hash: _hash, plan: _plan, ...rest } = row as typeof row & { plan?: unknown }
      return rest
    },
    async keyHash(id) {
      return rows.get(id)?.key_hash ?? null
    },
    async listForCandidate(userId) {
      return [...rows.values()].filter((r) => r.candidate_id === userId)
    },
    async firstName(userId) {
      return names[userId]?.split(" ")[0] ?? null
    },
    async background() {
      return toBackground(
        {
          target_roles: ["Data Analyst"],
          countries: ["AE"],
          experience_level: "fresher",
          education_level: "bachelors",
          pathways: ["job"],
        },
        { skills: [{ skills: ["SQL"] }] },
        []
      )
    },
    async markStarted(id, model) {
      const row = rows.get(id)
      if (!row || row.status !== "created") return false
      Object.assign(row, { status: "live", started_at: new Date().toISOString(), model })
      return true
    },
    async finish(id, report) {
      const row = rows.get(id)
      if (!row || !["created", "live"].includes(row.status)) return null
      Object.assign(row, {
        status: report.status,
        ended_at: new Date().toISOString(),
        duration_s: report.durationS,
        end_reason: report.reason || null,
        transcript: report.transcript,
        plan: report.plan ?? null,
      })
      return (await store.get(id))!
    },
    async markFailed(id, reason) {
      const row = rows.get(id)
      if (row) Object.assign(row, { status: "failed", end_reason: reason })
    },
    async plan(id) {
      return (rows.get(id) as { plan?: unknown } | undefined)?.plan ?? null
    },
    async claimScoring(id, staleBefore) {
      const row = rows.get(id)
      if (!row || !["completed", "abandoned"].includes(row.status)) return false
      const stale = row.score_status === "scoring" && (row.scoring_started_at ?? "") < staleBefore
      if (row.score_status !== null && row.score_status !== "failed" && !stale) return false
      Object.assign(row, { score_status: "scoring", scoring_started_at: new Date().toISOString() })
      return true
    },
    async saveScore(id, update) {
      const row = rows.get(id)
      if (!row) return null
      const done = update.status === "done"
      Object.assign(row, {
        score_status: update.status,
        score: done ? update.score : null,
        scorecard: done ? update.scorecard : null,
        scored_at: done ? new Date().toISOString() : null,
      })
      return store.get(id)
    },
    async sharedVerifications(candidateId) {
      const all = await Promise.all([...rows.keys()].map((id) => store.get(id)))
      return all
        .filter((r): r is NonNullable<typeof r> => r !== null)
        .filter(
          (r) =>
            r.candidate_id === candidateId &&
            r.kind === "verification" &&
            r.status === "completed" &&
            r.score_status === "done" &&
            r.share_results
        )
        .sort((a, b) => (b.ended_at ?? "").localeCompare(a.ended_at ?? ""))
    },
    async requestRecording(id, upload) {
      const row = rows.get(id)
      if (!row || row.recording_status === "ready" || row.recording_status === "deleted") {
        return false
      }
      Object.assign(row, {
        recording_status: "uploading",
        recording_path: upload.path,
        recording_media_type: upload.mediaType,
        recording_bytes: upload.bytes,
        recording_requested_at: new Date().toISOString(),
        recording_saved_at: null,
      })
      return true
    },
    async saveRecording(id, update) {
      const row = rows.get(id)
      if (!row) return null
      Object.assign(
        row,
        update.status === "ready"
          ? {
              recording_status: "ready",
              recording_bytes: update.bytes,
              recording_saved_at: new Date().toISOString(),
            }
          : { recording_status: update.status }
      )
      return store.get(id)
    },
    async recordingsToExpire(before, limit) {
      return [...rows.values()]
        .filter(
          (r) =>
            ["uploading", "ready", "failed"].includes(r.recording_status ?? "") &&
            (r.recording_saved_at ?? r.recording_requested_at ?? "") < before
        )
        .slice(0, limit)
        .map((r) => ({ id: r.id, path: r.recording_path }))
    },
    async setSharing(id, sharing) {
      const row = rows.get(id)
      if (!row || row.kind !== "verification") return null
      Object.assign(row, {
        share_results: sharing.shareResults,
        share_recording: sharing.shareRecording,
      })
      return store.get(id)
    },
    async logAiCall(row) {
      aiCalls.push(row)
    },
  }
  return { store, rows, consents, aiCalls, state }
}

/** Recording files in memory: what the browser "uploaded", by path. */
export function memoryRecordingFiles() {
  const files = new Map<string, number>()
  const removed: string[] = []
  const gateway: RecordingFiles = {
    async uploadUrl(path) {
      return `https://storage.test/upload/${path}?token=t`
    },
    async size(path) {
      return files.get(path) ?? null
    },
    async playbackUrl(path, seconds) {
      return `https://storage.test/play/${path}?expires=${seconds}`
    },
    async remove(paths) {
      for (const path of paths) {
        files.delete(path)
        removed.push(path)
      }
    },
  }
  return { gateway, files, removed }
}

export function fakeLiveKit() {
  const dispatches: { room: string; metadata: string }[] = []
  const tokens: { room: string; identity: string; name: string }[] = []
  const state = { fail: false }
  const gateway: LiveKitGateway = {
    serverUrl: "wss://lynx-test.livekit.cloud",
    async dispatchAgent(room, metadata) {
      if (state.fail) throw new Error("LiveKit is down")
      dispatches.push({ room, metadata })
    },
    async candidateToken(room, identity, name) {
      tokens.push({ room, identity, name })
      return `token-for-${identity}`
    },
  }
  return { gateway, dispatches, tokens, state }
}

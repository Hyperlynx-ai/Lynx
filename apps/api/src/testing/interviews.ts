/**
 * In-memory interviews and a fake LiveKit for API tests. The limits themselves
 * live in public.interview_create (covered by pgTAP); `limit` lets a test make
 * the next start fail with a given reason. Never imported by app code.
 */
import { toBackground } from "../modules/interviews/background.js"
import type { LiveKitGateway } from "../modules/interviews/livekit.js"
import type { SnapshotFiles } from "../modules/interviews/proctoring.js"
import type { RecordingFiles } from "../modules/interviews/recordings.js"
import {
  InterviewLimitError,
  type InterviewRow,
  type InterviewStore,
  type ProctoringEventRow,
} from "../modules/interviews/store.js"

export function memoryInterviews(
  names: Record<string, string> = {},
  emails: Record<string, string> = {}
) {
  const rows = new Map<string, InterviewRow & { key_hash: string }>()
  const events: ProctoringEventRow[] = []
  const consents: { userId: string; kind: string; granted: boolean; version: string }[] = []
  const aiCalls: Record<string, unknown>[] = []
  const state = { limit: null as InterviewLimitError["reason"] | null }
  /** Jobs in the feed (5.7), by id; postingId for an affiliated one. */
  const jobs = new Map<
    string,
    { title: string; company: string | null; description: string | null; postingId: string | null }
  >()
  let n = 0
  const uuid = () => `00000000-0000-4000-8d00-${String(++n).padStart(12, "0")}`

  const store: InterviewStore = {
    async create(input) {
      if (state.limit) throw new InterviewLimitError(state.limit)
      const job = input.jobId ? jobs.get(input.jobId) : undefined
      if (input.jobId && !job) throw new InterviewLimitError("job_not_found")
      const id = uuid()
      rows.set(id, {
        id,
        candidate_id: input.userId,
        kind: input.kind,
        track: input.track,
        status: "created",
        posting_id: input.kind === "job" ? (job?.postingId ?? null) : null,
        job_id: input.jobId,
        job_title: job?.title ?? null,
        job_company: job?.company ?? null,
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
        proctoring_started_at: null,
        proctoring_checks: null,
        integrity: null,
        integrity_review: null,
        integrity_review_note: null,
        integrity_reviewed_by: null,
        integrity_reviewed_at: null,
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
    async job(jobId) {
      const job = jobs.get(jobId)
      return job ? { title: job.title, company: job.company, description: job.description } : null
    },
    async jobInterview(userId, postingId) {
      const all = [...rows.values()].filter(
        (r) => r.candidate_id === userId && r.kind === "job" && r.posting_id === postingId
      )
      const newest = all.sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
      return newest ? store.get(newest.id) : null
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
    async startProctoring(id, checks) {
      const row = rows.get(id)
      if (!row || row.proctoring_started_at) return false
      Object.assign(row, {
        proctoring_started_at: new Date().toISOString(),
        proctoring_checks: checks,
      })
      return true
    },
    async proctoringEvents(id) {
      return events.filter((e) => e.interview_id === id).sort((a, b) => a.at_s - b.at_s)
    },
    async addProctoringEvents(added) {
      const now = new Date().toISOString()
      for (const e of added) events.push({ ...e, snapshot_deleted_at: null, created_at: now })
    },
    async setIntegrity(id, integrity) {
      const row = rows.get(id)
      if (!row) return null
      row.integrity = integrity
      return store.get(id)
    },
    async reviewIntegrity(id, review) {
      const row = rows.get(id)
      if (!row || row.integrity === null) return null
      Object.assign(row, {
        integrity_review: review.decision,
        integrity_review_note: review.note,
        integrity_reviewed_by: review.by,
        integrity_reviewed_at: new Date().toISOString(),
      })
      return store.get(id)
    },
    async reviewQueue(state, limit) {
      const all = await Promise.all([...rows.keys()].map((id) => store.get(id)))
      return all
        .filter((r): r is InterviewRow => r !== null)
        .filter(
          (r) =>
            r.status === "completed" &&
            r.integrity === "needs_review" &&
            (state === "to_review" ? r.integrity_review === null : r.integrity_review !== null)
        )
        .slice(0, limit)
        .map((r) => ({
          ...r,
          candidate: { name: names[r.candidate_id] ?? null, email: emails[r.candidate_id] ?? null },
          flags: events
            .filter((e) => e.interview_id === r.id)
            .reduce<Record<string, number>>((acc, e) => {
              acc[e.kind] = (acc[e.kind] ?? 0) + 1
              return acc
            }, {}),
        }))
    },
    async reviewCounts() {
      const queue = [...rows.values()].filter(
        (r) => r.status === "completed" && r.integrity === "needs_review"
      )
      return {
        to_review: queue.filter((r) => r.integrity_review === null).length,
        reviewed: queue.filter((r) => r.integrity_review !== null).length,
      }
    },
    async person(userId) {
      return { name: names[userId] ?? null, email: emails[userId] ?? null }
    },
    async snapshotsToExpire(before, limit) {
      return events
        .filter((e) => e.snapshot_path && e.created_at < before)
        .slice(0, limit)
        .map((e) => ({ id: e.id, path: e.snapshot_path! }))
    },
    async markSnapshotsDeleted(ids) {
      for (const e of events) {
        if (ids.includes(e.id)) {
          e.snapshot_path = null
          e.snapshot_deleted_at = new Date().toISOString()
        }
      }
    },
    async logAiCall(row) {
      aiCalls.push(row)
    },
  }
  return { store, rows, consents, aiCalls, state, events, jobs }
}

/** Snapshots in memory, by path. */
export function memorySnapshotFiles() {
  const files = new Map<string, Uint8Array>()
  const removed: string[] = []
  const gateway: SnapshotFiles = {
    async save(path, jpeg) {
      files.set(path, jpeg)
    },
    async urls(paths, seconds) {
      return new Map(
        paths
          .filter((p) => files.has(p))
          .map((p) => [p, `https://storage.test/snapshot/${p}?expires=${seconds}`])
      )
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

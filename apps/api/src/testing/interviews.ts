/**
 * In-memory interviews and a fake LiveKit for API tests. The limits themselves
 * live in public.interview_create (covered by pgTAP); `limit` lets a test make
 * the next start fail with a given reason. Never imported by app code.
 */
import { toBackground } from "../modules/interviews/background.js"
import type { LiveKitGateway } from "../modules/interviews/livekit.js"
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
      const { key_hash: _hash, ...rest } = row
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
    async logAiCall(row) {
      aiCalls.push(row)
    },
  }
  return { store, rows, consents, aiCalls, state }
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

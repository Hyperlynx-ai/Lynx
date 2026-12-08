/**
 * Interview recordings (chunk 5.5, ADR 0013). The candidate's browser records
 * a verification interview and uploads it straight to the private
 * interview-recordings bucket with a signed upload link from this API (the
 * file never passes through Vercel). Playback is a signed link valid for an
 * hour. Recordings are deleted RECORDING_KEEP_DAYS after the interview by the
 * daily job (expireRecordings).
 */

import type { SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"

import {
  RECORDING_KEEP_DAYS,
  RecordingMediaType,
  recordingKeptUntil,
  RecordingStatus,
} from "../../shared/interviews.js"
import type { InterviewRow, InterviewStore } from "./store.js"

export const RECORDING_BUCKET = "interview-recordings"

/** How long a playback link works. */
export const PLAYBACK_SECONDS = 60 * 60

/** An upload not confirmed within this time didn't finish (the page closed, or it failed). */
export const UPLOAD_STALE_MS = 30 * 60_000

/** The files themselves, in Supabase Storage (fakes in tests). */
export interface RecordingFiles {
  /** A one-time signed link the browser PUTs the file to (it may replace an earlier try). */
  uploadUrl(path: string): Promise<string>
  /** The stored file's size in bytes, or null if there is no file. */
  size(path: string): Promise<number | null>
  /** A link to watch the recording, valid for `seconds`. */
  playbackUrl(path: string, seconds: number): Promise<string>
  remove(paths: string[]): Promise<void>
}

export function createSupabaseRecordingFiles(db: SupabaseClient): RecordingFiles {
  const bucket = () => db.storage.from(RECORDING_BUCKET)
  return {
    async uploadUrl(path) {
      const { data, error } = await bucket().createSignedUploadUrl(path, { upsert: true })
      if (error) throw error
      return data.signedUrl
    },
    async size(path) {
      const slash = path.lastIndexOf("/")
      const name = path.slice(slash + 1)
      const { data, error } = await bucket().list(path.slice(0, slash), { search: name, limit: 5 })
      if (error) throw error
      const file = (data ?? []).find((f) => f.name === name)
      if (!file) return null
      const size = (file.metadata as { size?: unknown } | null)?.size
      return typeof size === "number" ? size : 0
    },
    async playbackUrl(path, seconds) {
      const { data, error } = await bucket().createSignedUrl(path, seconds)
      if (error) throw error
      return data.signedUrl
    },
    async remove(paths) {
      if (!paths.length) return
      const { error } = await bucket().remove(paths)
      if (error) throw error
    },
  }
}

/** Where an interview's recording lives: in the candidate's folder (removed with the account). */
export const recordingPath = (
  row: { id: string; candidate_id: string },
  type: RecordingMediaType
) => `${row.candidate_id}/${row.id}.${type === "video/mp4" ? "mp4" : "webm"}`

/** The recording's state as people see it: an upload that never finished counts as failed. */
export function recordingStatus(row: InterviewRow, now = Date.now()) {
  if (row.recording_status !== "uploading") return row.recording_status
  const asked = Date.parse(row.recording_requested_at ?? "")
  return Number.isFinite(asked) && now - asked > UPLOAD_STALE_MS ? "failed" : "uploading"
}

export const RecordingView = z.object({
  status: RecordingStatus,
  mediaType: RecordingMediaType.nullable(),
  bytes: z.number().nullable(),
  /** When it is (or was) deleted. */
  keptUntil: z.string().nullable(),
  /** A playback link valid for an hour, when it is saved. */
  url: z.string().nullable(),
})
export type RecordingView = z.infer<typeof RecordingView>

/** The recording for the candidate (or a recruiter it is shared with); null if none was made. */
export async function recordingView(
  row: InterviewRow,
  files: RecordingFiles | undefined
): Promise<RecordingView | null> {
  const status = recordingStatus(row)
  if (!status) return null
  const madeAt = row.ended_at ?? row.recording_requested_at
  const ready = status === "ready" && row.recording_path
  return {
    status,
    mediaType: RecordingMediaType.safeParse(row.recording_media_type).data ?? null,
    bytes: row.recording_bytes,
    keptUntil: madeAt ? recordingKeptUntil(madeAt).toISOString() : null,
    url: ready && files ? await files.playbackUrl(row.recording_path!, PLAYBACK_SECONDS) : null,
  }
}

/**
 * Deletes recordings older than RECORDING_KEEP_DAYS (and unfinished uploads
 * as old), marking each row "deleted". Run daily. Returns how many it removed.
 */
export async function expireRecordings(
  store: InterviewStore,
  files: RecordingFiles,
  now = Date.now()
): Promise<number> {
  const before = new Date(now - RECORDING_KEEP_DAYS * 86_400_000).toISOString()
  let removed = 0
  for (;;) {
    const due = await store.recordingsToExpire(before, 100)
    if (!due.length) return removed
    await files.remove(due.map((d) => d.path).filter((p): p is string => p !== null))
    for (const d of due) await store.saveRecording(d.id, { status: "deleted" })
    removed += due.length
    if (due.length < 100) return removed
  }
}

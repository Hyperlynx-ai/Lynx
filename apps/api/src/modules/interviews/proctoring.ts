/**
 * Interview proctoring (chunk 5.6, ADR 0013). The candidate's browser watches
 * a verification interview and reports flagged moments; camera flags come
 * with a small JPEG snapshot, kept in the private proctoring-snapshots
 * bucket for SNAPSHOT_KEEP_DAYS. This API works out the integrity summary
 * (shared `integritySummary`); "needs review" holds the badge until the
 * Hyperlynx team decides (AI-05: flag, never fail).
 */

import type { SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"

import {
  integritySummary,
  IntegrityReview,
  IntegritySummary,
  PROCTORING_FLAGS,
  ProctoringCheck,
  ProctoringFlag,
  SNAPSHOT_KEEP_DAYS,
  SNAPSHOT_MAX_BYTES,
  snapshotKeptUntil,
  verificationHold,
} from "../../shared/interviews.js"
import type { InterviewRow, InterviewStore, ProctoringEventRow } from "./store.js"

export const SNAPSHOT_BUCKET = "proctoring-snapshots"

/** How long a snapshot link works. */
export const SNAPSHOT_LINK_SECONDS = 60 * 60

/** Flagged moments still arrive for a while after the end (the browser sends what's left). */
export const LATE_REPORT_MS = 15 * 60_000

/** Snapshots in Supabase Storage (fakes in tests). */
export interface SnapshotFiles {
  save(path: string, jpeg: Uint8Array): Promise<void>
  /** Links valid for `seconds`, by path (missing files are left out). */
  urls(paths: string[], seconds: number): Promise<Map<string, string>>
  remove(paths: string[]): Promise<void>
}

export function createSupabaseSnapshotFiles(db: SupabaseClient): SnapshotFiles {
  const bucket = () => db.storage.from(SNAPSHOT_BUCKET)
  return {
    async save(path, jpeg) {
      const { error } = await bucket().upload(path, jpeg, {
        contentType: "image/jpeg",
        upsert: true,
      })
      if (error) throw error
    },
    async urls(paths, seconds) {
      const links = new Map<string, string>()
      if (!paths.length) return links
      const { data, error } = await bucket().createSignedUrls(paths, seconds)
      if (error) throw error
      for (const item of data ?? []) {
        if (item.path && item.signedUrl && !item.error) links.set(item.path, item.signedUrl)
      }
      return links
    },
    async remove(paths) {
      if (!paths.length) return
      const { error } = await bucket().remove(paths)
      if (error) throw error
    },
  }
}

/** In the candidate's folder, flat (account deletion empties the folder): <candidate>/<interview>-<event>.jpg */
export const snapshotPath = (row: { id: string; candidate_id: string }, eventId: string) =>
  `${row.candidate_id}/${row.id}-${eventId}.jpg`

/** A base64 JPEG from the browser, or null if it isn't one or is too big. */
export function decodeSnapshot(base64: string): Uint8Array | null {
  const data = base64.replace(/^data:image\/jpeg;base64,/, "")
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null
  const bytes = Buffer.from(data, "base64")
  // JPEG files start with FF D8 FF.
  if (bytes.length < 4 || bytes.length > SNAPSHOT_MAX_BYTES) return null
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null
  return new Uint8Array(bytes)
}

/** Whether a flag keeps a picture of the moment. */
export const takesSnapshot = (kind: string) =>
  (PROCTORING_FLAGS as Record<string, { snapshot: boolean }>)[kind]?.snapshot === true

/** Works out and stores the summary from the interview's flagged moments. */
export async function refreshIntegrity(store: InterviewStore, row: InterviewRow) {
  const events = await store.proctoringEvents(row.id)
  const summary = integritySummary(
    row.proctoring_checks,
    events.map((e) => ({ kind: e.kind, durationS: e.duration_s }))
  )
  if (summary === row.integrity) return row
  return (await store.setIntegrity(row.id, summary)) ?? row
}

export const FlaggedMoment = z.object({
  kind: ProctoringFlag,
  label: z.string(),
  /** Seconds into the interview. */
  at: z.number(),
  durationS: z.number(),
  /** A link valid for an hour, or null (no picture for this flag, or it was deleted). */
  snapshotUrl: z.string().nullable(),
  snapshotDeleted: z.boolean(),
})

export const IntegrityView = z.object({
  /** Null until the browser starts proctoring (or if it never did and the interview is live). */
  summary: IntegritySummary.nullable(),
  checks: z.array(ProctoringCheck),
  review: IntegrityReview.nullable(),
  /** Why an upheld flag was upheld (shown to the candidate). */
  reviewNote: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  /** Why the badge is held: waiting for review, or upheld. */
  hold: z.enum(["under_review", "upheld"]).nullable(),
  /** When the snapshots are deleted. */
  snapshotsKeptUntil: z.string().nullable(),
  moments: z.array(FlaggedMoment),
})
export type IntegrityView = z.infer<typeof IntegrityView>

const labelOf = (kind: string) =>
  (PROCTORING_FLAGS as Record<string, { label: string }>)[kind]?.label ?? kind

/** The integrity section of a proctored interview, with links to its snapshots. */
export async function integrityView(
  row: InterviewRow,
  events: ProctoringEventRow[],
  files: SnapshotFiles | undefined
): Promise<IntegrityView> {
  const paths = events.map((e) => e.snapshot_path).filter((p): p is string => Boolean(p))
  const links = files ? await files.urls(paths, SNAPSHOT_LINK_SECONDS) : new Map<string, string>()
  const firstSnapshot = events.find((e) => e.snapshot_path || e.snapshot_deleted_at)
  return {
    summary: row.integrity,
    checks: (row.proctoring_checks ?? []).filter(
      (c): c is ProctoringCheck => ProctoringCheck.safeParse(c).success
    ),
    review: row.integrity_review,
    reviewNote: row.integrity_review === "upheld" ? row.integrity_review_note : null,
    reviewedAt: row.integrity_reviewed_at,
    hold: verificationHold({
      integrity: row.integrity,
      integrityReview: row.integrity_review,
    }),
    snapshotsKeptUntil: firstSnapshot
      ? snapshotKeptUntil(firstSnapshot.created_at).toISOString()
      : null,
    moments: events
      .filter((e) => ProctoringFlag.safeParse(e.kind).success)
      .map((e) => ({
        kind: e.kind as ProctoringFlag,
        label: labelOf(e.kind),
        at: e.at_s,
        durationS: e.duration_s,
        snapshotUrl: e.snapshot_path ? (links.get(e.snapshot_path) ?? null) : null,
        snapshotDeleted: e.snapshot_deleted_at !== null,
      })),
  }
}

/**
 * Deletes snapshots older than SNAPSHOT_KEEP_DAYS (the daily job). The
 * flagged moments stay, marked as having had a picture. Returns how many
 * were deleted.
 */
export async function expireSnapshots(
  store: InterviewStore,
  files: SnapshotFiles,
  now = Date.now()
): Promise<number> {
  const before = new Date(now - SNAPSHOT_KEEP_DAYS * 86_400_000).toISOString()
  let deleted = 0
  // In batches, so one run can't time out on a backlog.
  for (let round = 0; round < 10; round++) {
    const due = await store.snapshotsToExpire(before, 100)
    if (!due.length) break
    await files.remove(due.map((s) => s.path))
    await store.markSnapshotsDeleted(due.map((s) => s.id))
    deleted += due.length
    if (due.length < 100) break
  }
  return deleted
}

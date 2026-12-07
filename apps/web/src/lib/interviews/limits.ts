import { PRACTICE_PER_DAY, VERIFICATION_EVERY_DAYS } from "@lynx/shared/interviews"

/**
 * What the candidate can start now, worked out from their own interviews the
 * same way `public.interview_create` decides (supabase/migrations/
 * 20261207100000_interviews.sql). Only for explaining: the database decides.
 */

type Row = {
  kind: string
  status: string
  createdAt: string
  startedAt: string | null
}

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** Practice interviews that count toward today's limit (failed and missed ones don't). */
function countedPractice(rows: readonly Row[], now: number) {
  return rows.filter(
    (r) =>
      r.kind === "practice" &&
      r.status !== "failed" &&
      r.status !== "no_show" &&
      now - Date.parse(r.createdAt) < DAY
  )
}

export function practiceLeft(rows: readonly Row[], now: number): number {
  return Math.max(0, PRACTICE_PER_DAY - countedPractice(rows, now).length)
}

/** When the next practice interview is possible, if the limit is reached. */
export function nextPracticeAt(rows: readonly Row[], now: number): Date | null {
  const counted = countedPractice(rows, now)
  if (counted.length < PRACTICE_PER_DAY) return null
  const oldest = Math.min(...counted.map((r) => Date.parse(r.createdAt)))
  return new Date(oldest + DAY)
}

/** When the next verification interview is possible (30 days after the last one that started). */
export function nextVerificationAt(rows: readonly Row[], now: number): Date | null {
  const wait = VERIFICATION_EVERY_DAYS * DAY
  const started = rows
    .filter((r) => r.kind === "verification" && r.startedAt)
    .map((r) => Date.parse(r.startedAt!))
    .filter((t) => now - t < wait)
  if (started.length === 0) return null
  return new Date(Math.max(...started) + wait)
}

/**
 * An interview that still blocks a new one: waiting to start (for up to 20
 * minutes) or running (for up to an hour), like the database's clean-up.
 */
export function openInterview<T extends Row>(rows: readonly T[], now: number): T | undefined {
  return rows.find(
    (r) =>
      (r.status === "created" && now - Date.parse(r.createdAt) < HOUR / 3) ||
      (r.status === "live" && r.startedAt !== null && now - Date.parse(r.startedAt) < HOUR)
  )
}

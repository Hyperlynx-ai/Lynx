import { PROCTORING_FLAGS, type ProctoringFlag } from "@lynx/shared/interviews"

/** A flagged moment: when it began (seconds into the interview) and how long it lasted. */
export type Moment = { kind: ProctoringFlag; at: number; durationS: number }

/** Which notice shows when several flags hold at once. */
export const NOTICE_ORDER: readonly ProctoringFlag[] = [
  "several_faces",
  "phone",
  "camera_off",
  "camera_covered",
  "no_face",
  "looking_away",
  "fullscreen_exit",
  "focus_lost",
  "tab_hidden",
]

/** Flags about the page: their notice can't be seen while they last, so it shows on return. */
const AFTERWARDS: readonly ProctoringFlag[] = ["tab_hidden", "focus_lost"]
export const AFTERWARDS_MS = 10_000

/** Longest time the API accepts. */
const MAX_SECONDS = 2 * 60 * 60

const seconds = (ms: number) => Math.min(MAX_SECONDS, Math.max(0, Math.round(ms / 1000)))

/**
 * Turns what the proctor sees each second into flagged moments (chunk 5.6).
 * A condition becomes a flag once it has lasted the flag's `confirmS`, so a
 * glance away or a blink isn't flagged; the moment is reported when it ends.
 * Browsers slow down timers in hidden tabs, so a condition that ends before
 * a tick confirmed it still counts if it lasted long enough.
 */
export class FlagTracker {
  private readonly since = new Map<ProctoringFlag, number>()
  private readonly confirmed = new Set<ProctoringFlag>()
  private readonly recent = new Map<ProctoringFlag, number>()

  constructor(
    /** When the interview started (ms): moments are timed from here. */
    private readonly origin: number,
    private readonly on: {
      /** A flag was confirmed while it lasts: the moment to take a snapshot. */
      confirmed?: (kind: ProctoringFlag) => void
      ended: (moment: Moment) => void
    }
  ) {}

  update(kind: ProctoringFlag, holds: boolean, now: number) {
    const began = this.since.get(kind)
    const needed = PROCTORING_FLAGS[kind].confirmS * 1000
    if (holds) {
      if (began === undefined) {
        this.since.set(kind, now)
      } else if (!this.confirmed.has(kind) && now - began >= needed) {
        this.confirmed.add(kind)
        this.on.confirmed?.(kind)
      }
      return
    }
    if (began === undefined) return
    this.since.delete(kind)
    const wasConfirmed = this.confirmed.delete(kind)
    if (!wasConfirmed && now - began < needed) return
    this.recent.set(kind, now)
    this.on.ended({ kind, at: seconds(began - this.origin), durationS: seconds(now - began) })
  }

  /** Ends whatever is still going on (the interview is over). */
  stop(now: number) {
    for (const kind of [...this.since.keys()]) this.update(kind, false, now)
  }

  /** The flag to tell the candidate about now, if any. */
  notice(now: number): ProctoringFlag | null {
    for (const kind of NOTICE_ORDER) if (this.confirmed.has(kind)) return kind
    for (const kind of AFTERWARDS) {
      const ended = this.recent.get(kind)
      if (ended !== undefined && now - ended < AFTERWARDS_MS) return kind
    }
    return null
  }
}

/** How far the nose may sit from the middle of the eyes, in eye widths, before it counts as turned away. */
export const TURNED_AWAY = 0.5

/**
 * Whether a face is turned sideways, from MediaPipe's face detector keypoints
 * (right eye, left eye, nose tip, ...). Looking down at notes isn't detected
 * this way, only turning the head (KL).
 */
export function turnedAway(keypoints: readonly { x: number; y: number }[]): boolean {
  const [right, left, nose] = keypoints
  if (!right || !left || !nose) return false
  const eyes = Math.abs(left.x - right.x)
  if (eyes < 1e-6) return true
  const yaw = (nose.x - (left.x + right.x) / 2) / eyes
  return Math.abs(yaw) > TURNED_AWAY
}

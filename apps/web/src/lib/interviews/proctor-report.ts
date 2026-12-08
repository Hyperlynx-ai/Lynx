import type { ProctoringCheck, ProctoringReport } from "@lynx/shared/interviews"

import type { Moment } from "./proctor-rules"

export type ReportedMoment = Moment & { snapshot?: string }

type Result = { ok: true } | { ok: false; error: string }

/** The calls to apps/api (server actions in the app; fakes in tests). */
export type ProctoringApi = {
  start(id: string, input: { checks: ProctoringCheck[] }): Promise<Result>
  report(id: string, report: ProctoringReport): Promise<Result>
}

/** At most this many moments per call: snapshots make each a few tens of KB. */
const BATCH = 5
/** Wait this long after a moment ends, so a few go together. */
const DELAY_MS = 2000
/** Refusals that won't change on a retry: drop what's queued. */
const FINAL = ["not_found", "not_proctored", "interview_over", "too_many_events", "invalid_input"]

/**
 * Sends flagged moments to apps/api (chunk 5.6): after the start was
 * accepted, a few at a time, keeping them when the network fails so the next
 * flush (or the one at the end of the interview) tries again.
 */
export class ProctoringReporter {
  private readonly queue: ReportedMoment[] = []
  private checks: ProctoringCheck[] | null = null
  private started = false
  private closed = false
  private chain: Promise<void> = Promise.resolve()
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly interviewId: string,
    private readonly api: ProctoringApi
  ) {}

  /** The proctor knows which checks it can run. */
  start(checks: ProctoringCheck[]) {
    this.checks = checks
    return this.flush()
  }

  add(moment: ReportedMoment) {
    if (this.closed) return
    this.queue.push(moment)
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), DELAY_MS)
  }

  /** Sends what's queued; resolves when this flush (and any before it) is done. */
  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.chain = this.chain.then(() => this.send()).catch(() => undefined)
    return this.chain
  }

  /** How many moments are still waiting to be sent. */
  get pending() {
    return this.queue.length
  }

  private async send() {
    if (this.closed || !this.checks) return
    if (!this.started) {
      const res = await this.api.start(this.interviewId, { checks: this.checks })
      if (!res.ok && FINAL.includes(res.error)) return this.close()
      if (!res.ok) return
      this.started = true
    }
    while (this.queue.length) {
      const batch = this.queue.slice(0, BATCH)
      const res = await this.api.report(this.interviewId, { events: batch })
      if (res.ok) {
        this.queue.splice(0, batch.length)
      } else if (FINAL.includes(res.error)) {
        return this.close()
      } else {
        return // network or server trouble: try again on the next flush
      }
    }
  }

  private close() {
    this.closed = true
    this.queue.length = 0
  }
}

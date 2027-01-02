export type SaveState = "saved" | "saving" | "failed"

const PAUSE_MS = 800
const RETRY_MS = 8000

/**
 * Saves the parts of a form that changed, shortly after the last keystroke and
 * one request at a time, so that an older save never lands on a newer one.
 * What couldn't be saved is kept and tried again.
 */
export class Autosave<Changes extends object> {
  private waiting: Partial<Changes> = {}
  private running: Promise<boolean> | null = null
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly send: (changes: Partial<Changes>) => Promise<boolean>,
    private readonly onState: (state: SaveState) => void
  ) {}

  get unsaved() {
    return Boolean(this.running) || Object.keys(this.waiting).length > 0
  }

  add(changes: Partial<Changes>) {
    this.waiting = { ...this.waiting, ...changes }
    this.onState("saving")
    this.later(PAUSE_MS)
  }

  /** Saves now. False when something is still unsaved. */
  async flush(): Promise<boolean> {
    this.stop()
    while (this.running) await this.running
    const changes = this.waiting
    if (!Object.keys(changes).length) return true
    this.waiting = {}
    this.onState("saving")
    this.running = this.send(changes).catch(() => false)
    const ok = await this.running
    this.running = null
    if (!ok) {
      // What was typed in the meantime is newer.
      this.waiting = { ...changes, ...this.waiting }
      this.onState("failed")
      this.later(RETRY_MS)
    } else if (!this.unsaved) {
      this.onState("saved")
    }
    return ok
  }

  /** No more tries by itself. */
  stop() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private later(ms: number) {
    this.stop()
    this.timer = setTimeout(() => void this.flush(), ms)
  }
}

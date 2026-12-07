import { describe, expect, it } from "vitest"

import { nextPracticeAt, nextVerificationAt, openInterview, practiceLeft } from "./limits"

const NOW = Date.parse("2026-12-07T12:00:00Z")
const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString()

const row = (kind: string, status: string, hours: number, started = true) => ({
  kind,
  status,
  createdAt: ago(hours),
  startedAt: started ? ago(hours) : null,
})

describe("practice limit", () => {
  it("counts the last 24 hours, but not failed or missed interviews", () => {
    const rows = [
      row("practice", "completed", 1),
      row("practice", "failed", 2),
      row("practice", "no_show", 3, false),
      row("practice", "abandoned", 23),
      row("practice", "completed", 25),
      row("verification", "completed", 4),
    ]
    expect(practiceLeft(rows, NOW)).toBe(1)
    expect(nextPracticeAt(rows, NOW)).toBeNull()
  })

  it("says when the next one opens up", () => {
    const rows = [
      row("practice", "completed", 1),
      row("practice", "completed", 5),
      row("practice", "abandoned", 20),
    ]
    expect(practiceLeft(rows, NOW)).toBe(0)
    expect(nextPracticeAt(rows, NOW)?.toISOString()).toBe("2026-12-07T16:00:00.000Z")
  })
})

describe("verification wait", () => {
  it("waits 30 days after the last verification that started", () => {
    expect(nextVerificationAt([row("verification", "completed", 24 * 10)], NOW)).toEqual(
      new Date(NOW + 20 * 24 * 3_600_000)
    )
    expect(nextVerificationAt([row("verification", "completed", 24 * 31)], NOW)).toBeNull()
    // One that never started doesn't count.
    expect(nextVerificationAt([row("verification", "no_show", 2, false)], NOW)).toBeNull()
  })
})

describe("open interview", () => {
  it("finds one waiting to start or running, ignoring stale ones", () => {
    expect(openInterview([row("practice", "created", 0.1, false)], NOW)).toBeDefined()
    expect(openInterview([row("practice", "created", 0.5, false)], NOW)).toBeUndefined()
    expect(openInterview([row("practice", "live", 0.5)], NOW)).toBeDefined()
    expect(openInterview([row("practice", "live", 2)], NOW)).toBeUndefined()
    expect(openInterview([row("practice", "completed", 0.1)], NOW)).toBeUndefined()
  })
})

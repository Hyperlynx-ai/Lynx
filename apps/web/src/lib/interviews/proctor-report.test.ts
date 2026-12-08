import { describe, expect, it, vi } from "vitest"

import type { ProctoringReport } from "@lynx/shared/interviews"

import { type ProctoringApi, ProctoringReporter } from "./proctor-report"

function fakeApi(answers: { start?: string[]; report?: string[] } = {}) {
  const starts: unknown[] = []
  const reports: { kind: string }[][] = []
  const answer = (queue: string[] | undefined) => {
    const next = queue?.shift() ?? "ok"
    return next === "ok" ? { ok: true as const } : { ok: false as const, error: next }
  }
  const api: ProctoringApi = {
    start: vi.fn(async (_id: string, input: unknown) => {
      starts.push(input)
      return answer(answers.start)
    }),
    report: vi.fn(async (_id: string, report: ProctoringReport) => {
      reports.push(report.events.map((e) => ({ kind: e.kind })))
      return answer(answers.report)
    }),
  }
  return { api, starts, reports }
}

const moment = (kind: "phone" | "tab_hidden", at = 10) => ({ kind, at, durationS: 3 })

describe("reporting flagged moments (5.6)", () => {
  it("starts first, then sends moments a few at a time", async () => {
    const { api, starts, reports } = fakeApi()
    const reporter = new ProctoringReporter("iv-1", api)
    for (let i = 0; i < 7; i++) reporter.add(moment("tab_hidden", i))
    await reporter.start(["face", "tab"])
    expect(starts).toEqual([{ checks: ["face", "tab"] }])
    expect(reports.map((r) => r.length)).toEqual([5, 2])
    expect(reporter.pending).toBe(0)
  })

  it("waits for the start before sending anything", async () => {
    const { api, reports } = fakeApi()
    const reporter = new ProctoringReporter("iv-1", api)
    reporter.add(moment("phone"))
    await reporter.flush()
    expect(reports).toEqual([])
    expect(reporter.pending).toBe(1)
  })

  it("keeps moments when the network fails and sends them on the next flush", async () => {
    const { api, reports } = fakeApi({ start: ["http_502"], report: ["http_500"] })
    const reporter = new ProctoringReporter("iv-1", api)
    reporter.add(moment("phone"))
    await reporter.start(["face"])
    expect(reports).toEqual([])
    await reporter.flush() // starts now; the report fails
    expect(reporter.pending).toBe(1)
    await reporter.flush()
    expect(reporter.pending).toBe(0)
    expect(reports).toHaveLength(2)
  })

  it("stops when the API says it's over", async () => {
    const { api, reports } = fakeApi({ report: ["interview_over"] })
    const reporter = new ProctoringReporter("iv-1", api)
    reporter.add(moment("phone"))
    await reporter.start(["face"])
    reporter.add(moment("tab_hidden"))
    await reporter.flush()
    expect(reports).toHaveLength(1)
    expect(reporter.pending).toBe(0)
  })
})

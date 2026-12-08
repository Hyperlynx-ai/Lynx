import { describe, expect, it } from "vitest"

import { memoryInterviews } from "../../testing/interviews.js"
import { JOB_DESCRIPTION_MAX, jobBrief, jobInterviewTaken, plainText } from "./jobs.js"

const ROW = { track: "job", job_id: "j-1", job_title: "Nurse", job_company: "Gulf Care" }

describe("the job brief (5.7)", () => {
  it("turns a job board's HTML into plain text", () => {
    expect(plainText("<ul><li>ICU&nbsp;care</li><li>BLS &amp; ACLS</li></ul>\n\n")).toBe(
      "ICU care BLS & ACLS"
    )
  })

  it("is only for the job track, and keeps to services/ai's limits", async () => {
    const db = memoryInterviews()
    db.jobs.set("j-1", {
      title: "ICU Nurse (new title)",
      company: "Gulf Care Hospital",
      description: "x ".repeat(6000),
      postingId: null,
    })
    expect(await jobBrief(db.store, { ...ROW, track: "technical" })).toBeNull()
    const brief = await jobBrief(db.store, ROW)
    // The title and company the interview started with.
    expect(brief).toMatchObject({ title: "Nurse", company: "Gulf Care" })
    expect(brief!.description!.length).toBe(JOB_DESCRIPTION_MAX)
    expect(await jobBrief(db.store, { ...ROW, job_id: null, job_title: " " })).toBeNull()
  })

  it("counts an interview that started and ended, not one that failed on our side", () => {
    const at = "2026-12-09T10:00:00Z"
    expect(jobInterviewTaken({ started_at: at, status: "completed" })).toBe(true)
    expect(jobInterviewTaken({ started_at: at, status: "abandoned" })).toBe(true)
    expect(jobInterviewTaken({ started_at: at, status: "failed" })).toBe(false)
    expect(jobInterviewTaken({ started_at: at, status: "live" })).toBe(false)
    expect(jobInterviewTaken({ started_at: null, status: "abandoned" })).toBe(false)
  })
})

import { describe, expect, it } from "vitest"

import {
  clock,
  interviewTitle,
  jobInterviewHref,
  questionOf,
  reviewLabel,
  startError,
} from "./copy"

describe("the room's status row", () => {
  it("reads the question Lynx is on from its attributes", () => {
    expect(questionOf({ "lynx.question": "2", "lynx.questions": "6" })).toEqual({ n: 2, total: 6 })
  })

  it("shows nothing before the first question or for odd values", () => {
    expect(questionOf(undefined)).toBeNull()
    expect(questionOf({ "lk.agent.state": "listening" })).toBeNull()
    expect(questionOf({ "lynx.question": "7", "lynx.questions": "6" })).toBeNull()
    expect(questionOf({ "lynx.question": "0", "lynx.questions": "6" })).toBeNull()
    expect(questionOf({ "lynx.question": "two", "lynx.questions": "6" })).toBeNull()
  })

  it("formats the clock", () => {
    expect(clock(192.7)).toBe("03:12")
    expect(clock(-5)).toBe("00:00")
  })
})

describe("job interviews (5.7)", () => {
  const job = { jobId: "j-1", title: "Junior Data Analyst", company: "Acme" }

  it("names an interview by its job, or its track", () => {
    expect(interviewTitle({ kind: "job", track: "job", job })).toBe(
      "Interview for Junior Data Analyst"
    )
    expect(interviewTitle({ kind: "practice", track: "job", job })).toBe(
      "Practice interview for Junior Data Analyst"
    )
    expect(interviewTitle({ kind: "verification", track: "technical" })).toBe(
      "Technical verification interview"
    )
  })

  it("names job interviews in the review queue", () => {
    const base = { track: "job", jobTitle: "Nurse", jobCompany: "Gulf Care" } as const
    expect(reviewLabel({ ...base, kind: "job" })).toBe("Job interview: Nurse at Gulf Care")
    expect(reviewLabel({ ...base, kind: "job", jobTitle: null })).toBe("Job interview")
    expect(
      reviewLabel({ kind: "verification", track: "behavioral", jobTitle: null, jobCompany: null })
    ).toBe("Behavioral verification")
  })

  it("links to the job's interview and says why it can't start", () => {
    expect(jobInterviewHref("j 1", "practice")).toBe(
      "/app/interviews/new?kind=practice&track=job&job=j%201"
    )
    expect(startError("job_interview_taken")).toMatch(/one try/)
    expect(startError("already_applied")).toMatch(/already applied/)
  })
})

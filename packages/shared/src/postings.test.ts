import { describe, expect, it } from "vitest"

import { PostingInput, publishProblems, salaryText } from "./postings"

const JOB = {
  title: "Junior Data Analyst",
  employmentType: "full_time",
  field: "data_ai",
  seniority: "entry",
  country: "AE",
  city: "Dubai",
  remote: false,
  salaryMin: 8000,
  salaryMax: 10000,
  salaryCurrency: "AED",
  salaryPeriod: "month",
  description: "x".repeat(120),
  deadline: null,
  screeningQuestions: ["Do you hold a valid UAE work permit?"],
  requireInterview: false,
} as const

describe("PostingInput", () => {
  it("accepts a complete job", () => {
    expect(PostingInput.safeParse(JOB).success).toBe(true)
  })

  it("needs a country unless the job is remote", () => {
    expect(PostingInput.safeParse({ ...JOB, country: null }).success).toBe(false)
    expect(PostingInput.safeParse({ ...JOB, country: null, remote: true }).success).toBe(true)
  })

  it("checks the salary range and its currency", () => {
    expect(PostingInput.safeParse({ ...JOB, salaryMax: 100 }).success).toBe(false)
    expect(PostingInput.safeParse({ ...JOB, salaryCurrency: null }).success).toBe(false)
    expect(
      PostingInput.safeParse({
        ...JOB,
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: null,
        salaryPeriod: null,
      }).success
    ).toBe(true)
  })

  it("allows three screening questions at most", () => {
    expect(
      PostingInput.safeParse({ ...JOB, screeningQuestions: ["Why us, honestly?", "a", "b", "c"] })
        .success
    ).toBe(false)
  })
})

describe("publishing", () => {
  it("needs a real description and a future deadline", () => {
    expect(publishProblems(JOB, "2026-11-29")).toEqual([])
    expect(
      publishProblems({ description: "Short.", deadline: "2026-11-01" }, "2026-11-29")
    ).toEqual(["description_too_short", "deadline_passed"])
  })

  it("writes the salary like the database does", () => {
    expect(salaryText(8000, 12000, "AED", "month")).toBe("AED 8,000–12,000 a month")
    expect(salaryText(50000, null, "EUR", "year")).toBe("EUR from 50,000 a year")
    expect(salaryText(null, null, "EUR", "year")).toBeNull()
  })
})

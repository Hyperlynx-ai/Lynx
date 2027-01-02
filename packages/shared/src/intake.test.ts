import { describe, expect, it } from "vitest"

import {
  applyChanges,
  applyReading,
  expectedDelivery,
  MIN_POSTING,
  missingIn,
  newAnswers,
  stageOf,
  type IntakeAnswers,
  type IntakeReading,
} from "./intake"

const all = { cv: true, linkedin: true, read: true }
const job = (title: string, company: string, more = {}) => ({
  ...{ title, company, location: "", start: "", end: "", scope: "", team: "", tools: "" },
  ...{ results: "", ...more },
})
let n = 0
const newId = () => `id-${++n}`

function complete(): IntakeAnswers {
  const answers = newAnswers({
    name: " Asha Rao ",
    phone: "+91 90000 00001",
    city: "Pune, India",
    linkedinUrl: "https://www.linkedin.com/in/asha-example",
    titles: ["Accountant", "Senior Accountant", "Finance Analyst", "One too many"],
  })
  Object.assign(answers.about, {
    ...{ nationality: "Indian", uaeStatus: "none", experienceYears: 0, noticeDays: 0 },
    weeklyHours: "3_to_5",
  })
  Object.assign(answers.goals, { targetPackage: "AED 12,000", startWithin: "3_months" })
  for (const target of answers.targets) target.posting = "x".repeat(MIN_POSTING)
  return answers
}

describe("what is missing", () => {
  it("is nothing in a complete form, also with zeros and without any work experience", () => {
    expect(complete().about.passportName).toBe("Asha Rao")
    expect(missingIn(complete(), all)).toEqual([])
  })

  it("names everything in an empty form, in the order of the steps", () => {
    const missing = missingIn(newAnswers({}), { cv: false, linkedin: false, read: false })
    const steps = missing.map((m) => m.step)
    expect([...new Set(steps)]).toEqual(["documents", "about", "targets", "jobs"])
    expect(missing).toContainEqual({
      ...{ step: "targets", field: "posting-2", text: "The full text of job posting 3" },
    })
  })

  it.each([
    ["90000 00001", "https://linkedin.com/in/asha", "phone"],
    ["+91 90000 00001", "https://example.test/asha", "linkedinUrl"],
    ["+91 90000 00001", "www.linkedin.com/feed", "linkedinUrl"],
  ])("checks the number and the address (%s, %s)", (phone, linkedinUrl, field) => {
    const answers = complete()
    Object.assign(answers.about, { phone, linkedinUrl })
    expect(missingIn(answers, all).map((m) => m.field)).toEqual([field])
  })

  it("asks for details about the last two jobs only", () => {
    const answers = complete()
    answers.jobs = ["a", "b", "c"].map((key) => ({ key, ...job(`Job ${key}`, "Sample") }))
    expect(missingIn(answers, all).map((m) => m.field)).toEqual([
      ...["a-scope", "a-results", "b-scope", "b-results"],
    ])
  })

  it("counts the questions that are neither answered nor skipped", () => {
    const answers = complete()
    const question = { question: "Do you have ACCA?", why: "", answer: " ", skipped: false }
    answers.questions = [
      { id: "1", ...question },
      { id: "2", ...question, skipped: true },
      { id: "3", ...question, answer: "Yes" },
    ]
    expect(missingIn(answers, all)).toMatchObject([
      { text: "An answer to one of Lynx's questions" },
    ])
  })
})

describe("saving while typing", () => {
  it("changes only the parts that were sent, and never a question's words", () => {
    const answers = complete()
    answers.questions = [{ id: "1", question: "Q?", why: "", answer: "", skipped: false }]
    const after = applyChanges(answers, {
      mainTarget: 2,
      questions: [
        { id: "1", answer: "Yes", skipped: false },
        { id: "unknown", answer: "x", skipped: false },
      ],
    })
    expect(after).toEqual({
      ...answers,
      mainTarget: 2,
      questions: [{ id: "1", question: "Q?", why: "", answer: "Yes", skipped: false }],
    })
  })
})

describe("Lynx's reading", () => {
  const reading: IntakeReading = {
    jobs: [job("Accountant", "Sample Traders", { scope: "Did the books", tools: "SAP" })],
    questions: [{ question: "Do you have ACCA?", why: "The posting asks" }],
  }

  it("fills an empty form", () => {
    const filled = applyReading(complete(), reading, newId)
    expect(filled.jobs).toMatchObject([{ title: "Accountant", scope: "Did the books" }])
    expect(filled.jobs[0]!.key).toBeTruthy()
    expect(filled.questions).toMatchObject([{ answer: "", skipped: false }])
  })

  it("never replaces what the customer wrote", () => {
    const before = applyReading(complete(), reading, newId)
    before.jobs[0]!.scope = "My own words"
    before.questions[0]!.answer = "Yes, since 2024"
    const after = applyReading(
      before,
      {
        jobs: [
          job("ACCOUNTANT", "Sample  Traders", { scope: "Something else", results: "Saved time" }),
          job("Intern", "Example & Co"),
        ],
        questions: [
          { question: "Do you have ACCA", why: "" },
          { question: "Which years?", why: "" },
        ],
      },
      newId
    )
    expect(after.jobs).toMatchObject([
      { title: "Accountant", scope: "My own words", tools: "SAP", results: "Saved time" },
      { title: "Intern" },
    ])
    expect(after.questions).toMatchObject([
      { question: "Do you have ACCA?", answer: "Yes, since 2024" },
      { question: "Which years?", answer: "" },
    ])
  })

  it("drops questions nobody answered when the documents changed", () => {
    const before = applyReading(complete(), reading, newId)
    expect(applyReading(before, { jobs: [], questions: [] }, newId).questions).toEqual([])
  })
})

describe("the clock", () => {
  const day = 86_400_000
  const now = Date.parse("2027-01-10T12:00:00Z")
  const at = (ms: number) => new Date(ms).toISOString()

  it("says where a customer stands", () => {
    expect(stageOf({ status: "draft", pausedAt: null })).toBe("form")
    expect(stageOf({ status: "draft", pausedAt: at(now) })).toBe("form")
    expect(stageOf({ status: "submitted", pausedAt: at(now) })).toBe("waiting")
    expect(stageOf({ status: "submitted", pausedAt: null })).toBe("working")
  })

  it("moves the delivery date by the days we wait", () => {
    const dueAt = at(now + 5 * day)
    expect(expectedDelivery({ dueAt: null, pausedAt: null }, now)).toBeNull()
    expect(expectedDelivery({ dueAt, pausedAt: null }, now)?.getTime()).toBe(now + 5 * day)
    const paused = expectedDelivery({ dueAt, pausedAt: at(now - 2 * day) }, now)
    expect(paused?.getTime()).toBe(now + 7 * day)
  })
})

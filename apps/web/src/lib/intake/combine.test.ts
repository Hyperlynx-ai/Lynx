import { newAnswers } from "@lynx/shared/intake"
import { describe, expect, it } from "vitest"

import type { Intake } from "./api"
import { combine } from "./combine"

const CV = { id: "cv-1", fileName: "My CV.pdf" }
const LINKEDIN = { fileName: "Profile.pdf", looksRight: true }

const intake = (second: number, more: Partial<Intake> = {}): Intake => ({
  ...{ stage: "form", answers: newAnswers({}), missing: [], cv: null, linkedin: null },
  ...{ toRead: false, mayContact: false, submittedAt: null, deliveryAt: null, questions: [] },
  savedAt: `2027-01-02T10:00:0${second}.1+00:00`,
  ...more,
})

describe("combine", () => {
  it("keeps the later save, whichever arrives first", () => {
    const early = intake(1)
    const late = intake(2, { linkedin: LINKEDIN })
    expect(combine(early, late)).toBe(late)
    expect(combine(late, early)).toBe(late)
  })

  it("keeps a CV that the later save didn't know about", () => {
    const withCv = intake(1, { cv: CV })
    const withProfile = intake(2, { linkedin: LINKEDIN })
    const both = { cv: CV, linkedin: LINKEDIN, toRead: true }
    expect(combine(withCv, withProfile)).toMatchObject(both)
    expect(combine(withProfile, withCv)).toMatchObject(both)
  })
})

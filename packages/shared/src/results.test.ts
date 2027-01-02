import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import { CvDraft, LinkedinDoc, ResultCheck, resultTitle, RoadmapDoc } from "./results"

const fixture = (name: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, "..", "fixtures", name), "utf8"))
const sample = fixture("results-sample.json")

describe("the results of the Core Program", () => {
  it("match the shared sample exactly (same check as services/ai)", () => {
    // Parsing strips unknown keys and fails on missing ones, so a round trip
    // catches drift between these schemas and the Python ones.
    const cv = { cv: fixture("cv-sample.json"), missing: sample.missing }
    expect(CvDraft.parse(cv)).toEqual(cv)
    expect(LinkedinDoc.parse(sample.linkedin)).toEqual(sample.linkedin)
    expect(RoadmapDoc.parse(sample.roadmap)).toEqual(sample.roadmap)
    expect(ResultCheck.array().parse(sample.checks)).toEqual(sample.checks)
  })

  it("have names the team knows", () => {
    expect(resultTitle("cv", "Senior Accountant")).toBe("CV for Senior Accountant")
    expect(resultTitle("cv", "")).toBe("CV")
    expect(resultTitle("roadmap", "Senior Accountant")).toBe("90-day roadmap")
  })
})

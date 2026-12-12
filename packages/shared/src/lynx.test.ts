import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"
import type { z } from "zod"

import { APPLICATION_STAGES } from "./applications"
import { CV_SECTIONS } from "./cv-edit"
import { FACT_CATEGORIES } from "./facts"
import { CHOOSABLE_TRACKS } from "./interviews"
import { FIELDS_OF_WORK } from "./jobs"
import {
  chatTitleFrom,
  isLynxRecruiterTool,
  isLynxTool,
  LYNX_CV_SECTIONS,
  LYNX_FACT_CATEGORIES,
  LYNX_JOB_FIELDS,
  LYNX_JOB_STATUSES,
  LYNX_JOB_TYPES,
  LYNX_PRACTICE_TRACKS,
  LYNX_RECRUITER_TOOL_STATUS,
  LYNX_SENIORITIES,
  LYNX_STAGES,
  LYNX_TOOL_STATUS,
  LynxMessageInput,
  LynxRecruiterToolArgs,
  LynxToolArgs,
} from "./lynx"
import { POSTING_STATUSES, POSTING_TYPES, SENIORITIES } from "./postings"

describe("chatTitleFrom", () => {
  it("keeps a short first message on one line", () => {
    expect(chatTitleFrom("  Any data analyst\njobs in Dubai?  ")).toBe(
      "Any data analyst jobs in Dubai?"
    )
  })

  it("cuts a long message at a word", () => {
    const title = chatTitleFrom(
      "I have two years of experience in logistics and want to move into supply chain analytics in Germany"
    )
    expect(title).toBe("I have two years of experience in logistics and want to…")
    expect(title.length).toBeLessThanOrEqual(61)
  })

  it("cuts a long unbroken word too", () => {
    expect(chatTitleFrom("x".repeat(100))).toBe(`${"x".repeat(60)}…`)
  })
})

describe("LynxMessageInput", () => {
  it("trims the message and accepts an app path", () => {
    const input = LynxMessageInput.parse({ content: "  Hello  ", page: "/app/opportunities" })
    expect(input.content).toBe("Hello")
  })

  it("refuses empty, too long, and pages that aren't app paths", () => {
    expect(LynxMessageInput.safeParse({ content: "   " }).success).toBe(false)
    expect(LynxMessageInput.safeParse({ content: "x".repeat(2001) }).success).toBe(false)
    expect(
      LynxMessageInput.safeParse({ content: "Hi", page: "https://example.test/app" }).success
    ).toBe(false)
    expect(LynxMessageInput.safeParse({ content: "Hi", page: "/app?x=<b>" }).success).toBe(false)
  })
})

const readContract = (file: string) =>
  (
    JSON.parse(readFileSync(join(import.meta.dirname, "..", "fixtures", file), "utf8")) as {
      tools: Record<string, { valid: unknown[]; invalid: unknown[] }>
    }
  ).tools

describe.each([
  ["candidates", "lynx-tools.json", LynxToolArgs, LYNX_TOOL_STATUS, isLynxTool],
  [
    "recruiters",
    "lynx-recruiter-tools.json",
    LynxRecruiterToolArgs,
    LYNX_RECRUITER_TOOL_STATUS,
    isLynxRecruiterTool,
  ],
] as const)("Lynx's tools for %s", (_who, file, args, status, isTool) => {
  const contract = readContract(file)
  const schemas = args as Record<string, z.ZodType>

  it("are the tools of the contract the AI service tests, each with a status line", () => {
    expect(Object.keys(args).sort()).toEqual(Object.keys(contract).sort())
    expect(Object.keys(status).sort()).toEqual(Object.keys(args).sort())
    expect(Object.keys(args).every(isTool)).toBe(true)
    expect(isTool("delete_everything")).toBe(false)
  })

  it("accept every valid example and refuse every invalid one", () => {
    for (const [name, examples] of Object.entries(contract)) {
      for (const example of examples.valid) {
        expect(
          schemas[name]!.safeParse(example).success,
          `${name} ${JSON.stringify(example)}`
        ).toBe(true)
      }
      for (const example of examples.invalid) {
        expect(
          schemas[name]!.safeParse(example).success,
          `${name} ${JSON.stringify(example)}`
        ).toBe(false)
      }
    }
  })
})

describe("the lists lynx.ts copies", () => {
  it("match facts, CV sections and interviews", () => {
    expect([...LYNX_FACT_CATEGORIES].sort()).toEqual(Object.keys(FACT_CATEGORIES).sort())
    expect([...LYNX_CV_SECTIONS].sort()).toEqual(
      Object.keys(CV_SECTIONS)
        .filter((s) => s !== "basics")
        .sort()
    )
    expect([...LYNX_PRACTICE_TRACKS]).toEqual([...CHOOSABLE_TRACKS])
  })

  it("match jobs and applications", () => {
    expect([...LYNX_JOB_STATUSES]).toEqual(Object.keys(POSTING_STATUSES))
    expect([...LYNX_STAGES].sort()).toEqual(Object.keys(APPLICATION_STAGES).sort())
    expect([...LYNX_JOB_TYPES]).toEqual(Object.keys(POSTING_TYPES))
    expect([...LYNX_SENIORITIES]).toEqual(Object.keys(SENIORITIES))
    expect([...LYNX_JOB_FIELDS]).toEqual(Object.keys(FIELDS_OF_WORK))
  })
})

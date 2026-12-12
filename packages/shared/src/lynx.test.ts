import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import { CV_SECTIONS } from "./cv-edit"
import { FACT_CATEGORIES } from "./facts"
import { CHOOSABLE_TRACKS } from "./interviews"
import {
  chatTitleFrom,
  isLynxTool,
  LYNX_CV_SECTIONS,
  LYNX_FACT_CATEGORIES,
  LYNX_PRACTICE_TRACKS,
  LYNX_TOOL_STATUS,
  LynxMessageInput,
  LynxToolArgs,
} from "./lynx"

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

describe("Lynx's tools", () => {
  const fixture = JSON.parse(
    readFileSync(join(import.meta.dirname, "..", "fixtures", "lynx-tools.json"), "utf8")
  ) as { tools: Record<string, { valid: unknown[]; invalid: unknown[] }> }

  it("has the same tools as the contract the AI service tests", () => {
    expect(Object.keys(LynxToolArgs).sort()).toEqual(Object.keys(fixture.tools).sort())
  })

  it("accepts every valid example and refuses every invalid one", () => {
    for (const [name, examples] of Object.entries(fixture.tools)) {
      if (!isLynxTool(name)) throw new Error(`unknown tool ${name}`)
      for (const args of examples.valid) {
        expect(LynxToolArgs[name].safeParse(args).success, `${name} ${JSON.stringify(args)}`).toBe(
          true
        )
      }
      for (const args of examples.invalid) {
        expect(LynxToolArgs[name].safeParse(args).success, `${name} ${JSON.stringify(args)}`).toBe(
          false
        )
      }
    }
  })

  it("keeps its copied lists in step with facts, CV sections and interviews", () => {
    expect([...LYNX_FACT_CATEGORIES].sort()).toEqual(Object.keys(FACT_CATEGORIES).sort())
    expect([...LYNX_CV_SECTIONS].sort()).toEqual(
      Object.keys(CV_SECTIONS)
        .filter((s) => s !== "basics")
        .sort()
    )
    expect([...LYNX_PRACTICE_TRACKS]).toEqual([...CHOOSABLE_TRACKS])
  })

  it("has a status line for every tool", () => {
    expect(Object.keys(LYNX_TOOL_STATUS).sort()).toEqual(Object.keys(LynxToolArgs).sort())
  })
})

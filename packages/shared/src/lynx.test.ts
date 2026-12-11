import { describe, expect, it } from "vitest"

import { chatTitleFrom, LynxMessageInput } from "./lynx"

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

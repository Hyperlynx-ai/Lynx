import { describe, expect, it } from "vitest"

import { clock, questionOf } from "./copy"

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

import { describe, expect, it } from "vitest"

import { EMAIL_CATEGORIES, EMAIL_KIND_LABELS, EMAIL_KINDS } from "./emails"

describe("emails", () => {
  it("every email that can be turned off names a real choice, and every choice but the 8.2 and 8.3 ones has an email", () => {
    const used = new Set(Object.values(EMAIL_KINDS).filter(Boolean))
    for (const category of used) expect(EMAIL_CATEGORIES).toHaveProperty(category!)
    const missing = Object.keys(EMAIL_CATEGORIES).filter((c) => !used.has(c as never))
    expect(missing).toEqual(["job_alerts", "newsletter"])
  })

  it("every email has a name for the send log", () => {
    expect(Object.keys(EMAIL_KIND_LABELS).sort()).toEqual(Object.keys(EMAIL_KINDS).sort())
  })
})

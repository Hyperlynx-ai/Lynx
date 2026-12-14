import { describe, expect, it } from "vitest"

import { confirmUrl, continuePath, safeNext } from "./redirect"

describe("continuePath", () => {
  it("keeps the recruiter claim from a Google sign-up", () => {
    const params = new URLSearchParams({ code: "abc", expect: "recruiter", claim: "1" })
    expect(continuePath(params)).toBe("/auth/continue?expect=recruiter&claim=1")
  })

  it("keeps where to go next, and never the one-time code", () => {
    const params = new URLSearchParams({
      code: "abc",
      expect: "recruiter",
      next: "/recruiter/join?token=t",
      claim: "1",
    })
    const path = continuePath(params)
    expect(path).not.toContain("code")
    expect(new URL(path, "https://x.test").searchParams.get("next")).toBe("/recruiter/join?token=t")
  })

  it("works without hints", () => {
    expect(continuePath(new URLSearchParams({ code: "abc" }))).toBe("/auth/continue")
  })
})

describe("safeNext", () => {
  it("allows paths on this site only", () => {
    expect(safeNext("/app/cv", "/app")).toBe("/app/cv")
    expect(safeNext("https://evil.example", "/app")).toBe("/app")
    expect(safeNext("//evil.example", "/app")).toBe("/app")
  })
})

describe("confirmUrl", () => {
  it("always has a query string for the email's template to add to", () => {
    expect(confirmUrl("https://x.test", { expect: "candidate", next: undefined })).toBe(
      "https://x.test/auth/confirm?expect=candidate"
    )
    expect(confirmUrl("https://x.test", { next: "/reset-password" })).toBe(
      "https://x.test/auth/confirm?next=%2Freset-password"
    )
  })
})

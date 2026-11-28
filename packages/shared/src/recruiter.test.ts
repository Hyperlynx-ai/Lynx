import { describe, expect, it } from "vitest"

import {
  CompanyInput,
  domainsMatch,
  emailDomainOf,
  InviteInput,
  normalizeWebsite,
  websiteDomain,
} from "./recruiter"

describe("websiteDomain", () => {
  it("reads the host from common ways of writing a website", () => {
    expect(websiteDomain("acme.com")).toBe("acme.com")
    expect(websiteDomain("https://www.Acme.com/careers/")).toBe("acme.com")
    expect(websiteDomain("http://jobs.acme.co.uk")).toBe("jobs.acme.co.uk")
  })

  it("refuses things that aren't public web addresses", () => {
    for (const bad of [
      "",
      "acme",
      "ftp://acme.com",
      "https://localhost",
      "acme .com",
      "https://a:b@acme.com",
      "https://acme.com:8080",
    ]) {
      expect(websiteDomain(bad)).toBeNull()
    }
  })
})

describe("normalizeWebsite", () => {
  it("keeps the scheme, host and path", () => {
    expect(normalizeWebsite("Acme.com/")).toBe("https://acme.com")
    expect(normalizeWebsite("http://www.acme.com/en/")).toBe("http://www.acme.com/en")
  })
})

describe("domainsMatch", () => {
  it("accepts the same domain and subdomains either way", () => {
    expect(domainsMatch("acme.com", "acme.com")).toBe(true)
    expect(domainsMatch("uk.acme.com", "acme.com")).toBe(true)
    expect(domainsMatch("acme.com", "careers.acme.com")).toBe(true)
  })

  it("flags other domains", () => {
    expect(domainsMatch("acme.ae", "acme.com")).toBe(false)
    expect(domainsMatch("notacme.com", "acme.com")).toBe(false)
    expect(domainsMatch("", "acme.com")).toBe(false)
  })
})

describe("inputs", () => {
  it("reads the email domain", () => {
    expect(emailDomainOf("Ada@Acme.COM ")).toBe("acme.com")
    expect(emailDomainOf("nobody")).toBe("")
  })

  it("validates the company form", () => {
    expect(
      CompanyInput.safeParse({ name: " Acme ", website: "acme.com", country: "AE", about: null })
        .data
    ).toEqual({ name: "Acme", website: "acme.com", country: "AE", about: null })
    expect(
      CompanyInput.safeParse({ name: "Acme", website: "acme", country: null, about: null }).success
    ).toBe(false)
  })

  it("lower-cases invite emails", () => {
    expect(InviteInput.parse({ email: " Bo@Acme.com" }).email).toBe("bo@acme.com")
    expect(InviteInput.safeParse({ email: "not an email" }).success).toBe(false)
  })
})

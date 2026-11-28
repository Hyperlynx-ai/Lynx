// GENERATED from packages/shared/src/recruiter.ts by scripts/shared-sync.mjs.
// Do not edit: change the original and run `pnpm shared:sync`.

import { z } from "zod"

import { CountryCode } from "./candidate.js"

/**
 * Recruiter companies (chunk 4.1, ADR 0012): statuses, roles, the company
 * form and the automatic email-domain check. Values match the check
 * constraints in supabase/migrations/*_companies.sql.
 */

export const COMPANY_STATUSES = {
  pending: "Pending review",
  approved: "Approved",
  rejected: "Rejected",
} as const
export const CompanyStatus = z.enum(["pending", "approved", "rejected"])
export type CompanyStatus = z.infer<typeof CompanyStatus>

export const COMPANY_ROLES = { admin: "Company admin", member: "Recruiter" } as const
export const CompanyRole = z.enum(["admin", "member"])
export type CompanyRole = z.infer<typeof CompanyRole>

/** Days an invite link stays valid (matches the column default). */
export const INVITE_DAYS = 14

const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

function parseWebsite(website: string): URL | null {
  const raw = website.trim()
  if (!raw || /\s/.test(raw)) return null
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`)
    if (url.protocol !== "https:" && url.protocol !== "http:") return null
    if (url.username || url.password || url.port) return null
    return HOST.test(url.hostname.toLowerCase()) ? url : null
  } catch {
    return null
  }
}

/** The website's host, lowercase, without "www."; null if it isn't a web address. */
export function websiteDomain(website: string): string | null {
  const url = parseWebsite(website)
  return url ? url.hostname.toLowerCase().replace(/^www\./, "") : null
}

/** The website as stored: scheme, host and path, without a trailing slash. */
export function normalizeWebsite(website: string): string | null {
  const url = parseWebsite(website)
  if (!url) return null
  const path = url.pathname.replace(/\/+$/, "")
  return `${url.protocol}//${url.hostname.toLowerCase()}${path}`
}

/** The part of an email address after "@", lowercase ("" when there is none). */
export function emailDomainOf(email: string): string {
  const at = email.lastIndexOf("@")
  return at === -1
    ? ""
    : email
        .slice(at + 1)
        .trim()
        .toLowerCase()
}

/**
 * The automatic check (roadmap 4.1): the email domain belongs to the
 * website's domain when they are equal or one is a subdomain of the other
 * (uk.acme.com and acme.com). A mismatch (acme.ae and acme.com) doesn't
 * block anything; the admin queue flags it.
 */
export function domainsMatch(emailDomain: string, website: string): boolean {
  const a = emailDomain.toLowerCase()
  const b = website.toLowerCase()
  if (!a || !b) return false
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`)
}

/** What a recruiter fills in to create or edit their company. */
export const CompanyInput = z.object({
  name: z.string().trim().min(1).max(120),
  website: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .refine((v) => websiteDomain(v) !== null, "Use the company's website address, like acme.com"),
  country: CountryCode.nullable(),
  about: z.string().trim().max(1000).nullable(),
})
export type CompanyInput = z.infer<typeof CompanyInput>

/** A colleague's work email for an invite link. */
export const InviteInput = z.object({
  email: z
    .string()
    .trim()
    .max(320)
    .pipe(z.email())
    .transform((v) => v.toLowerCase()),
})

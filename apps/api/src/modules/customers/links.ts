import { createHmac, timingSafeEqual } from "node:crypto"

/**
 * A customer's personal link (ADR 0017): /join/<token>. It opens one place in
 * one programme for the first account that uses it. The token names the place
 * and is signed with EMAIL_LINK_SECRET, so that an admin can copy the same link
 * again without us storing it. `version` is part of it: a new version in the
 * database makes the old link useless.
 */

const signature = (secret: string, id: string, version: number) =>
  createHmac("sha256", secret).update(`customer-link:v1:${id}:${version}`).digest()

export const signCustomerLink = (secret: string, id: string, version: number) =>
  `${id}.${version}.${signature(secret, id, version).toString("base64url")}`

/** Which place a link is for, or null if we didn't make it. */
export function readCustomerLink(
  secret: string,
  token: string
): { id: string; version: number } | null {
  const [id, number, given, ...rest] = token.split(".")
  if (!id || !/^[0-9a-f-]{36}$/.test(id) || !/^[1-9]\d{0,8}$/.test(number ?? "")) return null
  if (!given || rest.length) return null
  const version = Number(number)
  const expected = signature(secret, id, version)
  const actual = Buffer.from(given, "base64url")
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
  return { id, version }
}

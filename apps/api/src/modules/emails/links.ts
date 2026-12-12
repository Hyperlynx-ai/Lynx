import { createHmac, timingSafeEqual } from "node:crypto"

import { EmailCategory } from "../../shared/emails.js"

/**
 * The links under an email that stop it (ADR 0016). They work without
 * signing in and don't expire, so the token only says whose emails of which
 * kind it is about, signed with EMAIL_LINK_SECRET. Whoever has it can change
 * that person's email choices and nothing else.
 */

const signature = (secret: string, userId: string, category: string) =>
  createHmac("sha256", secret).update(`email-link:v1:${userId}:${category}`).digest()

export const signEmailLink = (secret: string, userId: string, category: EmailCategory) =>
  `${userId}.${category}.${signature(secret, userId, category).toString("base64url")}`

/** Whose emails of which kind a link is about, or null if we didn't make it. */
export function readEmailLink(
  secret: string,
  token: string
): { userId: string; category: EmailCategory } | null {
  const [userId, name, given, ...rest] = token.split(".")
  const category = EmailCategory.safeParse(name)
  if (!userId || !given || rest.length || !category.success) return null
  const expected = signature(secret, userId, category.data)
  const actual = Buffer.from(given, "base64url")
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
  return { userId, category: category.data }
}

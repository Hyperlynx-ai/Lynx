/**
 * Returns `next` only if it is a path on this site; otherwise `fallback`.
 * Prevents open redirects through ?next=https://evil.example.
 */
export function safeNext(next: string | null | undefined, fallback: string): string {
  if (!next) return fallback
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback
  try {
    const url = new URL(next, "http://placeholder.local")
    if (url.origin !== "http://placeholder.local") return fallback
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return fallback
  }
}

/** Sign-in hints that /auth/callback passes on to /auth/continue unchanged. */
const CONTINUE_PARAMS = ["expect", "next", "claim"] as const

/**
 * Where /auth/callback sends the user once the session exists: /auth/continue
 * with the hints the sign-in page set (which area they expected, where to go
 * next, and `claim=1` when a Google sign-up from a recruiter page may become
 * a recruiter account). Dropping `claim` once made every new Google
 * recruiter account a candidate account.
 */
export function continuePath(params: URLSearchParams): string {
  const out = new URLSearchParams()
  for (const key of CONTINUE_PARAMS) {
    const value = params.get(key)
    if (value) out.set(key, value)
  }
  const query = out.toString()
  return `/auth/continue${query ? `?${query}` : ""}`
}

/** The login emails we send a link in: confirming an address, a new password. */
export type EmailLinkType = "email" | "recovery"

export const isEmailLinkType = (type: unknown): type is EmailLinkType =>
  type === "email" || type === "recovery"

/**
 * Where the link in a login email leads: /auth/confirm on this site. Needs at
 * least one hint: the email's template adds the token to the query string
 * (packages/emails/src/auth.tsx).
 */
export function confirmUrl(
  origin: string,
  hints: { expect: string; next?: string } | { next: string }
): string {
  const given = Object.entries(hints).filter(([, value]) => value)
  return `${origin}/auth/confirm?${new URLSearchParams(given)}`
}

import { NextResponse, type NextRequest } from "next/server"

import { fetchWithEmailLink } from "@/lib/emails/api"

/**
 * The address in each email's `List-Unsubscribe` header and footer (ADR
 * 0016). Opening it changes nothing, because mail scanners open every link:
 * it leads to the page with the switches.
 */
export function GET(request: NextRequest) {
  const url = new URL("/email-preferences", request.nextUrl.origin)
  const token = request.nextUrl.searchParams.get("token")
  if (token) url.searchParams.set("token", token)
  return NextResponse.redirect(url, 303)
}

/** "Unsubscribe" in the mail app itself (RFC 8058): turns that kind of email off at once. */
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? ""
  const res = await fetchWithEmailLink("set", { token, enabled: false }).catch(() => null)
  if (res?.ok) return new NextResponse("You won't get these emails any more.")
  const status = res && res.status < 500 ? 404 : 503
  return new NextResponse("That didn't work. Open the link in the email instead.", { status })
}

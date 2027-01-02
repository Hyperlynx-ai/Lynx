import { NextResponse, type NextRequest } from "next/server"

import { SourceSlug } from "@lynx/shared/customers"

import { apiBaseUrl } from "@/lib/api/server"
import { CAME_FROM_COOKIE, CAME_FROM_DAYS, isRobot } from "@/lib/customers/came-from"

/**
 * A channel's short link (/go/instagram): counts the visit, remembers the first
 * channel a visitor came through, and opens the website.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const response = NextResponse.redirect(new URL("/", request.nextUrl.origin), { status: 307 })
  response.headers.set("Cache-Control", "no-store")
  const slug = SourceSlug.safeParse((await params).slug.toLowerCase())
  if (!slug.success || isRobot(request.headers.get("user-agent"))) return response

  // Never keep a visitor waiting for the count.
  const found = await fetch(`${apiBaseUrl()}/go/${slug.data}`, {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(3000),
  })
    .then((res) => (res.ok ? (res.json() as Promise<{ found: boolean }>) : null))
    .catch(() => null)
  if (found?.found && !request.cookies.has(CAME_FROM_COOKIE)) {
    response.cookies.set(CAME_FROM_COOKIE, slug.data, {
      httpOnly: true,
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
      path: "/",
      maxAge: CAME_FROM_DAYS * 24 * 60 * 60,
    })
  }
  return response
}

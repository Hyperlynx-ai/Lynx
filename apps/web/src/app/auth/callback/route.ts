import { NextResponse, type NextRequest } from "next/server"

import { continuePath } from "@/lib/auth/redirect"
import { createClient } from "@/lib/supabase/server"

/**
 * Landing point for Google sign-in, and for email links while Supabase's own
 * templates send them (/auth/confirm passes their code on). Exchanges
 * the one-time code for a session, then hands over to /auth/continue, which
 * decides where the user goes.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl
  const code = searchParams.get("code")

  const failed = new URL("/login", origin)
  failed.searchParams.set("error", "callback")

  if (!code) return NextResponse.redirect(failed)

  const supabase = await createClient()
  const { error } = await supabase.auth.exchangeCodeForSession(code)
  if (error) return NextResponse.redirect(failed)

  return NextResponse.redirect(new URL(continuePath(searchParams), origin))
}

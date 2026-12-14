"use server"

import { redirect } from "next/navigation"

import { continuePath, isEmailLinkType } from "@/lib/auth/redirect"
import { createClient } from "@/lib/supabase/server"

/** Uses a login email's one-time token, then goes on like any other login. */
export async function confirmLink(form: FormData) {
  const params = new URLSearchParams()
  for (const [name, value] of form) if (typeof value === "string") params.set(name, value)
  const type = params.get("type")
  const token = params.get("token_hash")
  if (token && isEmailLinkType(type)) {
    const { error } = await (await createClient()).auth.verifyOtp({ type, token_hash: token })
    if (!error) redirect(continuePath(params))
  }
  const failed = new URLSearchParams({ error: "expired" })
  for (const hint of ["expect", "next"]) {
    const value = params.get(hint)
    if (value) failed.set(hint, value)
  }
  redirect(`/auth/confirm?${failed}`)
}

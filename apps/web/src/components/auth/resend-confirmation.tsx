"use client"

import { useState } from "react"

import { Button } from "@lynx/ui/components/button"

import { confirmUrl } from "@/lib/auth/redirect"
import { createClient } from "@/lib/supabase/client"

import { authErrorMessage } from "./messages"

/** Sends the confirmation email again. */
export function ResendConfirmation({
  email,
  role,
  next,
}: {
  email: string
  role: "candidate" | "recruiter"
  next?: string
}) {
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState("")

  async function resend() {
    setPending(true)
    setMessage("")
    const { error } = await createClient().auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: confirmUrl(window.location.origin, { expect: role, next }) },
    })
    setPending(false)
    setMessage(error ? authErrorMessage(error) : "Sent again. It can take a minute to arrive.")
  }

  return (
    <div className="flex flex-col items-start gap-gap-sm">
      <Button type="button" variant="heroSecondary" disabled={pending} onClick={resend}>
        {pending ? "Sending…" : "Send the email again"}
      </Button>
      <p role="status" className="text-small text-text-secondary">
        {message}
      </p>
    </div>
  )
}

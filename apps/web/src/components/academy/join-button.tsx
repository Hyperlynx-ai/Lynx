"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"

import { joinProgramme } from "@/lib/customers/join-action"

const ERRORS: Record<string, string> = {
  link_invalid: "This link no longer works. Ask our team for a new one.",
  link_used: "This link was already used with another account. Log in with that one.",
  link_ended: "This place was cancelled. Write to our team if that's a mistake.",
  link_already_in: "This account already has a place in the programme.",
}

/** Takes the place behind a personal link and opens the candidate's home page. */
export function JoinButton({ token }: { token: string }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  return (
    <div className="flex flex-col items-start gap-gap-sm">
      <Button
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null)
            const result = await joinProgramme(token)
            if (result.ok) router.push("/app")
            else setError(ERRORS[result.error ?? ""] ?? "That didn't work. Try again in a moment.")
          })
        }
      >
        {pending ? "Opening your place" : "Open my place"}
      </Button>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  )
}

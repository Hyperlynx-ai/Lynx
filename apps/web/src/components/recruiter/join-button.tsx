"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"

import { acceptInvite } from "@/lib/recruiter/actions"
import { shortLabel } from "@/lib/text"

const ERRORS: Record<string, string> = {
  invite_invalid: "This invite no longer works. Ask your colleague for a new one.",
  invite_other_email: "This invite is for another email address.",
  already_member: "You already belong to a company.",
}

/** Accepts an invite link and goes to the recruiter home. */
export function JoinButton({ token, companyName }: { token: string; companyName: string }) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="flex flex-col items-start gap-gap-sm">
      <Button
        disabled={pending}
        onClick={async () => {
          setError(null)
          setPending(true)
          const result = await acceptInvite(token)
          if (!result.ok) {
            setPending(false)
            setError(ERRORS[result.error] ?? "That didn't work. Try again.")
            return
          }
          router.push("/recruiter")
        }}
      >
        {pending ? "Joining" : `Join ${shortLabel(companyName)}`}
      </Button>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  )
}

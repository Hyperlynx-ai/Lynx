"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button } from "@lynx/ui/components/button"

import { withdrawApplication } from "@/lib/applications/actions"
import { shortLabel } from "@/lib/text"

/** Withdraw an application, after a second click that names the job. */
export function WithdrawButton({ id, title }: { id: string; title: string }) {
  const router = useRouter()
  const [confirming, setConfirming] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)

  if (!confirming) {
    return (
      <Button variant="link" onClick={() => setConfirming(true)}>
        Withdraw
      </Button>
    )
  }
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <Button
        variant="link"
        disabled={pending}
        onClick={async () => {
          setPending(true)
          const result = await withdrawApplication(id)
          setPending(false)
          if (!result.ok) return setError(true)
          setConfirming(false)
          router.refresh()
        }}
      >
        {pending ? "Withdrawing" : `Withdraw from ${shortLabel(title)}`}
      </Button>
      <Button variant="link" onClick={() => setConfirming(false)}>
        Keep
      </Button>
      {error ? (
        <span className="text-small text-error">That didn&apos;t work. Try again.</span>
      ) : null}
    </span>
  )
}

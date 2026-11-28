"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button } from "@lynx/ui/components/button"
import { Field } from "@lynx/ui/components/field"
import { Notice } from "@lynx/ui/components/notice"
import { Textarea } from "@lynx/ui/components/textarea"

import { reviewCompany } from "@/app/admin/recruiters/actions"
import { shortLabel } from "@/lib/text"

/** Approve a company, or reject it with a note its recruiters see. */
export function ReviewControls({
  id,
  name,
  status,
}: {
  id: string
  name: string
  status: "pending" | "approved" | "rejected"
}) {
  const router = useRouter()
  const [rejecting, setRejecting] = useState(false)
  const [note, setNote] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function review(decision: "approve" | "reject") {
    setError(null)
    setPending(true)
    const result = await reviewCompany(
      id,
      decision,
      decision === "reject" ? note.trim() || null : null
    )
    setPending(false)
    if (!result.ok) return setError("The decision wasn't saved. Try again.")
    setRejecting(false)
    router.refresh()
  }

  if (rejecting) {
    return (
      <div className="flex flex-col gap-gap-sm border-t border-border pt-4">
        <Field
          htmlFor={`note-${id}`}
          label="Note for the recruiter"
          hint="Optional. Shown on their home page, so write it to them."
        >
          <Textarea
            id={`note-${id}`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={3}
            aria-describedby={`note-${id}-hint`}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-4">
          <Button variant="heroSecondary" disabled={pending} onClick={() => review("reject")}>
            {pending ? "Rejecting" : `Reject ${shortLabel(name)}`}
          </Button>
          <Button variant="link" onClick={() => setRejecting(false)}>
            Keep
          </Button>
        </div>
        {error ? <Notice tone="error">{error}</Notice> : null}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-gap-sm border-t border-border pt-4">
      <div className="flex flex-wrap items-center gap-4">
        {status !== "approved" ? (
          <Button variant="heroSecondary" disabled={pending} onClick={() => review("approve")}>
            {pending ? "Approving" : `Approve ${shortLabel(name)}`}
          </Button>
        ) : null}
        {status !== "rejected" ? (
          <Button variant="link" disabled={pending} onClick={() => setRejecting(true)}>
            {status === "approved" ? "Withdraw approval" : "Reject"}
          </Button>
        ) : null}
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  )
}

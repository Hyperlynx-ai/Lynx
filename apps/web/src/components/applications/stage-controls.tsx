"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import type { ApplicationStage } from "@lynx/shared/applications"
import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"

import { setApplicationStage } from "@/lib/applications/actions"
import { shortLabel } from "@/lib/text"

/** The moves from each stage, in the order they're offered. */
const MOVES: Record<ApplicationStage, { stage: ApplicationStage; label: string }[]> = {
  new: [
    { stage: "shortlisted", label: "Shortlist" },
    { stage: "rejected", label: "Reject" },
  ],
  shortlisted: [
    { stage: "hired", label: "Mark as hired" },
    { stage: "rejected", label: "Reject" },
    { stage: "new", label: "Move back to New" },
  ],
  hired: [{ stage: "shortlisted", label: "Move back to Shortlisted" }],
  rejected: [{ stage: "new", label: "Move back to New" }],
}

/** Stage buttons in the applicant drawer. The candidate is notified of each move. */
export function StageControls({
  id,
  stage,
  name,
}: {
  id: string
  stage: ApplicationStage
  name: string
}) {
  const router = useRouter()
  const [pending, setPending] = useState<ApplicationStage | null>(null)
  const [confirmReject, setConfirmReject] = useState(false)
  const [error, setError] = useState(false)

  async function move(next: ApplicationStage) {
    setError(false)
    setPending(next)
    const result = await setApplicationStage(id, next)
    setPending(null)
    setConfirmReject(false)
    if (!result.ok) return setError(true)
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-gap-sm">
      <div className="flex flex-wrap items-center gap-gap-sm">
        {MOVES[stage].map((m, i) =>
          m.stage === "rejected" ? (
            confirmReject ? (
              <span key={m.stage} className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <Button variant="link" disabled={pending !== null} onClick={() => move("rejected")}>
                  {pending === "rejected" ? "Rejecting" : `Reject ${shortLabel(name)}`}
                </Button>
                <Button variant="link" onClick={() => setConfirmReject(false)}>
                  Keep
                </Button>
              </span>
            ) : (
              <Button key={m.stage} variant="link" onClick={() => setConfirmReject(true)}>
                Reject
              </Button>
            )
          ) : (
            <Button
              key={m.stage}
              variant={i === 0 ? "heroPrimary" : "heroSecondary"}
              disabled={pending !== null}
              onClick={() => move(m.stage)}
            >
              {pending === m.stage ? "Saving" : m.label}
            </Button>
          )
        )}
      </div>
      {confirmReject ? (
        <p className="text-small text-text-secondary">
          {name} gets a notification that you won&apos;t move forward. You can undo it later.
        </p>
      ) : null}
      {error ? <Notice tone="error">The stage wasn&apos;t changed. Try again.</Notice> : null}
    </div>
  )
}

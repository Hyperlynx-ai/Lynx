"use client"

import { useRouter } from "next/navigation"
import { useRef, useState } from "react"

import { Button } from "@lynx/ui/components/button"
import { Field } from "@lynx/ui/components/field"
import { Notice } from "@lynx/ui/components/notice"
import { Textarea } from "@lynx/ui/components/textarea"

import { reviewIntegrity } from "@/app/admin/interviews/actions"
import { type FlaggedMoment, FlaggedMoments } from "@/components/interviews/flagged-moments"
import { clock } from "@/lib/interviews/copy"

/** A moment starts this many seconds before it was flagged, to see what led to it. */
const LEAD_IN_S = 3

/**
 * The recording with the flagged moments under it (chunk 5.6): each moment
 * jumps the player to just before it. Without a recording, the moments and
 * their pictures are all there is.
 */
export function ReviewPlayer({ url, moments }: { url: string | null; moments: FlaggedMoment[] }) {
  const video = useRef<HTMLVideoElement>(null)

  function jump(at: number) {
    const player = video.current
    if (!player) return
    player.currentTime = Math.max(0, at - LEAD_IN_S)
    void player.play().catch(() => undefined)
    player.focus()
  }

  return (
    <div className="flex flex-col gap-gap-sm">
      {url ? (
        <video
          ref={video}
          controls
          playsInline
          preload="metadata"
          src={url}
          aria-label="Recording of the interview"
          className="aspect-video w-full border border-border bg-surface"
        />
      ) : null}
      {moments.length ? (
        <FlaggedMoments
          moments={moments}
          action={
            url
              ? (m) => (
                  <Button variant="link" className="h-auto p-0" onClick={() => jump(m.at)}>
                    Watch from {clock(Math.max(0, m.at - LEAD_IN_S))}
                  </Button>
                )
              : undefined
          }
        />
      ) : null}
    </div>
  )
}

/**
 * Clear the flags (the badge stands, recruiters see "cleared after review")
 * or uphold them with a note the candidate reads (no badge, not shared).
 */
export function IntegrityReviewControls({
  id,
  review,
}: {
  id: string
  review: "cleared" | "upheld" | null
}) {
  const router = useRouter()
  const [upholding, setUpholding] = useState(false)
  const [note, setNote] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function decide(decision: "cleared" | "upheld") {
    setError(null)
    if (decision === "upheld" && !note.trim()) {
      return setError("Write the note first: the candidate reads why.")
    }
    setPending(true)
    const result = await reviewIntegrity(id, decision, decision === "upheld" ? note.trim() : null)
    setPending(false)
    if (!result.ok) return setError("The decision wasn't saved. Try again.")
    setUpholding(false)
    setNote("")
    router.refresh()
  }

  if (upholding) {
    return (
      <div className="flex flex-col gap-gap-sm">
        <Field
          htmlFor="uphold-note"
          label="Note for the candidate"
          hint="Required. Shown on their interview page: say what you saw, kindly and plainly."
        >
          <Textarea
            id="uphold-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={3}
            aria-describedby="uphold-note-hint"
          />
        </Field>
        <div className="flex flex-wrap items-center gap-4">
          <Button variant="heroSecondary" disabled={pending} onClick={() => decide("upheld")}>
            {pending ? "Upholding" : "Uphold the flags"}
          </Button>
          <Button variant="link" onClick={() => setUpholding(false)}>
            Keep
          </Button>
        </div>
        {error ? <Notice tone="error">{error}</Notice> : null}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-gap-sm">
      <div className="flex flex-wrap items-center gap-4">
        {review !== "cleared" ? (
          <Button variant="heroSecondary" disabled={pending} onClick={() => decide("cleared")}>
            {pending ? "Clearing" : "Clear the flags"}
          </Button>
        ) : null}
        {review !== "upheld" ? (
          <Button variant="link" disabled={pending} onClick={() => setUpholding(true)}>
            {review === "cleared" ? "Uphold instead" : "Uphold"}
          </Button>
        ) : null}
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  )
}

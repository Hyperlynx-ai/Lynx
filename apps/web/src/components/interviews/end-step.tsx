"use client"

import Link from "next/link"
import { useEffect, useState } from "react"

import type { InterviewStatus } from "@lynx/shared/interviews"
import { Button } from "@lynx/ui/components/button"
import { Headline } from "@lynx/ui/components/headline"
import { LoadingState } from "@lynx/ui/components/states"

import { interviewStatus } from "@/lib/interviews/actions"
import { clock } from "@/lib/interviews/copy"
import type { Recording } from "@/lib/interviews/recorder"

import { RecordingUpload } from "./recording-upload"

/** How the room closed, as the browser saw it. */
export type EndReason = "lynx_left" | "lynx_missing" | "you_left" | "connection_lost"

/** Lynx reports a minute or so after the room closes; we look for this long. */
const POLL_MS = 2_000
const POLL_FOR_MS = 45_000

const OUTCOMES: Partial<Record<InterviewStatus, { title: string; lede: string }>> = {
  completed: {
    title: "Interview finished",
    lede: "Thanks for talking with Lynx. Your transcript is ready, and Lynx scores your answers when you open it: it takes a minute or two.",
  },
  abandoned: {
    title: "Interview ended early",
    lede: "It ended before the planned time. You can still read what was said, and get a scorecard if you answered at least two questions.",
  },
  failed: {
    title: "The interview didn't work",
    lede: "Something went wrong on our side, not yours. It doesn't count toward your practice limit; try again in a few minutes.",
  },
  no_show: {
    title: "Lynx didn't hear from you",
    lede: "The room closed before you joined. It doesn't count toward your practice limit.",
  },
}

/** While the API still has the interview open: what the browser saw. */
const WAITING: Record<EndReason, { title: string; lede: string }> = {
  lynx_left: {
    title: "Interview finished",
    lede: "Lynx is saving the transcript. This takes a moment.",
  },
  lynx_missing: {
    title: "Lynx couldn't start the interview",
    lede: "We're checking what happened. If it was on our side, it doesn't count toward your practice limit.",
  },
  you_left: { title: "You ended the interview", lede: "Lynx is saving the transcript." },
  connection_lost: {
    title: "Your connection dropped",
    lede: "The interview couldn't continue. Lynx is saving what was said so far.",
  },
}

/**
 * After the room (roadmap 5.2): waits for Lynx's report, then says how the
 * interview ended and leads to the scorecard and transcript (5.4). A recorded
 * interview's file uploads here (5.5).
 */
export function EndStep({
  interviewId,
  reason,
  recorded = false,
  recording = null,
}: {
  interviewId: string
  reason: EndReason
  /** The interview was meant to be recorded (verification). */
  recorded?: boolean
  recording?: Recording | null
}) {
  const [result, setResult] = useState<{
    status: InterviewStatus
    durationS: number | null
  } | null>(null)
  const [gaveUp, setGaveUp] = useState(false)

  useEffect(() => {
    let stopped = false
    const deadline = Date.now() + POLL_FOR_MS
    async function poll() {
      const latest = await interviewStatus(interviewId).catch(() => null)
      if (stopped) return
      if (latest && latest.status !== "created" && latest.status !== "live") {
        setResult(latest)
      } else if (Date.now() > deadline) {
        setGaveUp(true)
      } else {
        setTimeout(() => void poll(), POLL_MS)
      }
    }
    void poll()
    return () => {
      stopped = true
    }
  }, [interviewId])

  const copy = (result && OUTCOMES[result.status]) || WAITING[reason]
  const transcriptHref = `/app/interviews/${interviewId}`

  return (
    <div className="flex max-w-4xl flex-col gap-gap-md">
      <Headline as="h1" size="title" title={copy.title} lede={copy.lede} />
      {result?.durationS ? (
        <p className="text-body text-text-secondary">
          Length{" "}
          <span className="font-mono text-mono text-text-primary tabular">
            {clock(result.durationS)}
          </span>
        </p>
      ) : null}
      {!result && !gaveUp ? <LoadingState label="waiting for Lynx's report" /> : null}
      {recording ? <RecordingUpload interviewId={interviewId} recording={recording} /> : null}
      {recorded && !recording && reason !== "lynx_missing" ? (
        <p className="text-body text-text-secondary">
          No recording was made: your browser couldn&apos;t record this interview.
        </p>
      ) : null}
      {gaveUp ? (
        <p className="text-body text-text-secondary">
          Lynx is taking longer than usual. The transcript appears on the interview&apos;s page
          within a few minutes.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-gap-md">
        {result?.status === "completed" || result?.status === "abandoned" || gaveUp ? (
          <Button asChild variant="heroPrimary">
            <Link href={transcriptHref}>See your scorecard</Link>
          </Button>
        ) : null}
        <Button asChild variant="heroSecondary">
          <Link href="/app/interviews">Back to interviews</Link>
        </Button>
      </div>
    </div>
  )
}

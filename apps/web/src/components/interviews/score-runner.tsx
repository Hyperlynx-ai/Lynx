"use client"

import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"

import type { ScoreStatus } from "@lynx/shared/interviews"
import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"
import { LoadingState } from "@lynx/ui/components/states"

import { scoreInterview } from "@/lib/interviews/actions"

/** While someone else's request scores it (another tab, or a cut-off request), look again. */
const RECHECK_MS = 10_000
const RECHECK_FOR_MS = 5 * 60_000

const ERRORS: Record<string, string> = {
  daily_limit: "You've reached today's limit for scorecards. Open this interview again tomorrow.",
  ai_not_configured: "Scoring isn't switched on yet. Try again later.",
}

/**
 * Gets the scorecard (5.4): asks Lynx to score the interview the first time
 * it's opened, waits while it's being scored, and offers a retry after a
 * failure. The page re-renders with the scorecard when it's saved.
 */
export function ScoreRunner({
  interviewId,
  status,
}: {
  interviewId: string
  status: ScoreStatus | null
}) {
  const router = useRouter()
  const [phase, setPhase] = useState<"scoring" | "waiting" | "failed">(
    status === "failed" ? "failed" : status === "scoring" ? "waiting" : "scoring"
  )
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)

  async function run() {
    setPhase("scoring")
    setError(null)
    const result = await scoreInterview(interviewId).catch(() => null)
    if (result?.ok) return router.refresh()
    if (result?.error === "scoring_in_progress" || result === null) {
      // Another request is scoring it, or this one was cut off: it may still finish.
      return setPhase("waiting")
    }
    setError(result.error)
    setPhase("failed")
  }

  // Score once on the first visit (React's development double-mount runs this twice).
  useEffect(() => {
    if (status === null && !started.current) {
      started.current = true
      void run()
    }
    // run only reads stable values
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status])

  // Another request finished scoring it without success.
  useEffect(() => {
    if (status === "failed") setPhase((p) => (p === "waiting" ? "failed" : p))
  }, [status])

  useEffect(() => {
    if (phase !== "waiting") return
    const until = Date.now() + RECHECK_FOR_MS
    const timer = setInterval(() => {
      if (Date.now() > until) {
        clearInterval(timer)
        setPhase("failed")
      } else router.refresh()
    }, RECHECK_MS)
    return () => clearInterval(timer)
  }, [phase, router])

  if (phase === "failed") {
    return (
      <Notice tone="error" title="Lynx couldn't score this interview">
        {(error && ERRORS[error]) ?? "Something went wrong on our side. Your transcript is safe."}
        {error === "daily_limit" ? null : (
          <span className="mt-3 block">
            <Button type="button" variant="heroSecondary" onClick={() => void run()}>
              Score it again
            </Button>
          </span>
        )}
      </Notice>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <LoadingState label="lynx is scoring your answers" />
      <p className="text-body text-text-secondary">
        This takes a minute or two. You can read the transcript below meanwhile.
      </p>
    </div>
  )
}

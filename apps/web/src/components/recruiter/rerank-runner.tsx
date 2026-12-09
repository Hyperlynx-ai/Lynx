"use client"

import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"

import type { RerankState } from "@lynx/shared/search"
import { LoadingState } from "@lynx/ui/components/states"

/**
 * Starts the re-rank through a route rather than a server action: server
 * actions run one at a time, and this one can take a minute.
 */
async function rerankSearch(id: string) {
  const res = await fetch("/recruiter/search/rerank", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  })
  return { ok: res.ok }
}

/** While another request re-ranks (another tab, or a cut-off request), look again. */
const RECHECK_MS = 6_000
const RECHECK_FOR_MS = 4 * 60_000

const UNAVAILABLE: Record<string, string> = {
  daily_limit:
    "Lynx's ranking is used up for today, so these are ordered by how closely each profile matches your search.",
}

/**
 * Lynx's second look at the top 20 results (6.2): asks for it once when the
 * results first show, waits while it runs, and the page re-renders with
 * Lynx's order and reasons when they're saved. The results are usable meanwhile.
 */
export function RerankRunner({
  searchId,
  state,
  error,
}: {
  searchId: string
  state: RerankState
  error: string | null
}) {
  const router = useRouter()
  const [waiting, setWaiting] = useState(state === "running")
  const started = useRef<string | null>(null)

  // Ask once per search (React's development double-mount runs this twice).
  useEffect(() => {
    if (state !== "waiting" || started.current === searchId) return
    started.current = searchId
    void rerankSearch(searchId)
      .catch(() => null)
      .then((result) => {
        if (result?.ok) router.refresh()
        // Another request is ranking it, or this one was cut off: it may still finish.
        else setWaiting(true)
      })
  }, [state, searchId, router])

  useEffect(() => {
    if (!waiting || state === "done" || state === "unavailable") return
    const until = Date.now() + RECHECK_FOR_MS
    const timer = setInterval(() => {
      if (Date.now() > until) {
        clearInterval(timer)
        setWaiting(false)
      } else router.refresh()
    }, RECHECK_MS)
    return () => clearInterval(timer)
  }, [waiting, state, router])

  if (state === "waiting" || state === "running") {
    return (
      <div className="flex flex-col gap-2">
        <LoadingState label="lynx is reading the top profiles" />
        <p className="text-body text-text-secondary">
          Lynx orders the top 20 by fit and says why. This takes up to a minute; the results below
          are ready to read meanwhile.
        </p>
      </div>
    )
  }
  if (state === "unavailable") {
    return (
      <p className="text-small text-text-secondary">
        {(error && UNAVAILABLE[error]) ??
          "Lynx couldn't rank these just now, so they're ordered by how closely each profile matches your search."}
      </p>
    )
  }
  return null
}

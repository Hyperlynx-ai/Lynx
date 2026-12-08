import type { Metadata } from "next"
import Link from "next/link"

import { INTEGRITY_REVIEWS, INTERVIEW_TRACKS, PROCTORING_FLAGS } from "@lynx/shared/interviews"
import { Badge } from "@lynx/ui/components/badge"
import { Card } from "@lynx/ui/components/card"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { EmptyState } from "@lynx/ui/components/states"
import { cn } from "@lynx/ui/lib/utils"

import { getReviewQueue, type QueuedInterview } from "@/lib/interviews/admin-api"
import { day } from "@/lib/interviews/copy"

export const metadata: Metadata = { title: "Admin · Interviews" }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const STATES = { to_review: "To review", reviewed: "Reviewed" } as const

/** "2 × Phone in view · 1 × Left the interview tab", most frequent first. */
function flagLine(flags: QueuedInterview["flags"]) {
  return Object.entries(flags)
    .sort(([, a], [, b]) => b - a)
    .map(
      ([kind, n]) =>
        `${n} × ${PROCTORING_FLAGS[kind as keyof typeof PROCTORING_FLAGS]?.label ?? kind}`
    )
    .join(" · ")
}

/**
 * The review queue for proctored interviews (chunk 5.6, ADR 0013): those
 * whose flags add up to "needs review" wait here, oldest first, holding the
 * candidate's badge until someone decides.
 */
export default async function AdminInterviewsPage({ searchParams }: Props) {
  const params = await searchParams
  const state = params.state === "reviewed" ? "reviewed" : "to_review"
  const { data, status } = await getReviewQueue(state)

  return (
    <div className="flex flex-col gap-gap-md">
      <Headline
        as="h1"
        size="title"
        title="Interview reviews"
        lede="Verification interviews whose proctoring flags need a person. Watch the flagged moments, then clear them or uphold them; until then the candidate's badge waits."
      />
      <nav aria-label="Review state" className="flex gap-6 overflow-x-auto border-b border-border">
        {(Object.keys(STATES) as (keyof typeof STATES)[]).map((s) => (
          <Link
            key={s}
            href={s === "to_review" ? "/admin/interviews" : `/admin/interviews?state=${s}`}
            aria-current={s === state ? "page" : undefined}
            className={cn(
              "-mb-px shrink-0 border-b py-3 text-label transition-colors duration-200 ease-standard",
              s === state
                ? "border-text-primary text-text-primary"
                : "border-transparent text-text-secondary hover:text-text-primary"
            )}
          >
            {STATES[s]}
            {data ? (
              <span className="ml-2 font-mono text-mono tabular">{data.counts[s]}</span>
            ) : null}
          </Link>
        ))}
      </nav>

      {!data ? (
        <Notice tone="error" title="Couldn't load the queue">
          {status === 503
            ? "Interviews aren't switched on in the API."
            : `The API didn't answer (HTTP ${status}). Try again in a moment.`}
        </Notice>
      ) : data.interviews.length === 0 ? (
        <EmptyState
          title={state === "to_review" ? "Nothing to review." : "No reviews yet."}
          description={
            state === "to_review"
              ? "Verification interviews appear here when their flags need a person."
              : "Interviews you clear or uphold are listed here."
          }
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {data.interviews.map((i) => {
            const name = i.candidate.name ?? i.candidate.email ?? "Deleted account"
            const flags = flagLine(i.flags)
            return (
              <li key={i.id}>
                <Card interactive className="relative h-full gap-2">
                  <div className="flex items-start justify-between gap-gap-sm">
                    <h2 className="min-w-0 text-heading [overflow-wrap:anywhere] text-text-primary">
                      {/* The link covers the whole card. */}
                      <Link
                        href={`/admin/interviews/${i.id}`}
                        className="outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent"
                      >
                        {name}
                      </Link>
                    </h2>
                    {i.review ? (
                      <Badge
                        tone={i.review === "cleared" ? "accent" : "neutral"}
                        className="shrink-0"
                      >
                        {INTEGRITY_REVIEWS[i.review]}
                      </Badge>
                    ) : (
                      <Badge tone="warning" dot className="shrink-0">
                        Needs review
                      </Badge>
                    )}
                  </div>
                  <p className="text-small text-text-secondary">
                    {INTERVIEW_TRACKS[i.track]} verification
                    {i.endedAt ? ` · ${day(i.endedAt)}` : ""}
                    {i.durationS !== null
                      ? ` · ${Math.max(1, Math.round(i.durationS / 60))} min`
                      : ""}
                    {i.score !== null ? (
                      <>
                        {" · Score "}
                        <span className="font-mono text-mono text-text-primary tabular">
                          {i.score}
                        </span>
                      </>
                    ) : null}
                  </p>
                  <p className="text-small text-text-secondary">
                    {flags || "No flagged moments: the camera checks didn't run."}
                  </p>
                  {i.reviewedAt ? (
                    <p className="text-small text-text-secondary">Reviewed {day(i.reviewedAt)}</p>
                  ) : null}
                </Card>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

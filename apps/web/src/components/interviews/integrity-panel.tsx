import type { ReactNode } from "react"

import { SNAPSHOT_KEEP_DAYS, VERIFICATION_EVERY_DAYS } from "@lynx/shared/interviews"
import { Badge } from "@lynx/ui/components/badge"
import { Notice } from "@lynx/ui/components/notice"

import type { InterviewDetail } from "@/lib/interviews/api"
import { day } from "@/lib/interviews/copy"

import { FlaggedMoments } from "./flagged-moments"

type Proctoring = NonNullable<InterviewDetail["proctoring"]>

/**
 * What proctoring noted in a verification or job interview, as the candidate
 * sees it (chunk 5.6, owner 2026-12-08: notices and a summary): the integrity
 * summary, the Hyperlynx team's decision when there was one, and every
 * flagged moment with its picture. Flags never fail anyone on their own
 * (AI-05). A job interview (5.7) gives no badge: what counts is what the
 * company sees with the application.
 */
export function IntegrityPanel({
  proctoring,
  live,
  forJob = false,
}: {
  proctoring: Proctoring
  live: boolean
  forJob?: boolean
}) {
  const p = proctoring
  const watched = p.checks.includes("face")
  return (
    <div className="flex flex-col gap-gap-sm">
      <Summary proctoring={p} live={live} watched={watched} forJob={forJob} />
      {p.review === "upheld" ? (
        <Notice title="The flags were upheld">
          {p.reviewNote ? <span className="block">{p.reviewNote}</span> : null}
          <span className="mt-2 block">
            {forJob
              ? "The company doesn't see this interview with your application."
              : `This interview doesn't give the Lynx Verified badge, and recruiters don't see it. You can take another verification interview ${VERIFICATION_EVERY_DAYS} days after this one.`}
          </span>
        </Notice>
      ) : null}
      {p.moments.length ? (
        <>
          <h3 className="mt-2 text-label text-text-primary">Flagged moments</h3>
          <FlaggedMoments moments={p.moments} />
          <p className="max-w-[62ch] text-small text-text-secondary">
            Times are from the start of the recording.{" "}
            {p.snapshotsKeptUntil
              ? `Pictures are kept until ${day(p.snapshotsKeptUntil)}, then deleted.`
              : `Pictures are kept for ${SNAPSHOT_KEEP_DAYS} days.`}
          </p>
        </>
      ) : null}
    </div>
  )
}

function Summary({
  proctoring: p,
  live,
  watched,
  forJob,
}: {
  proctoring: Proctoring
  live: boolean
  watched: boolean
  forJob: boolean
}) {
  const line = (badge: ReactNode, text: string) => (
    <div className="flex flex-col gap-2">
      <p className="flex flex-wrap items-center gap-2">{badge}</p>
      <p className="max-w-[62ch] text-body text-text-secondary">{text}</p>
    </div>
  )
  if (live) {
    return line(
      <Badge dot>In progress</Badge>,
      "The integrity check is finished when the interview ends."
    )
  }
  if (p.review === "cleared") {
    return line(
      <Badge tone="accent" dot>
        Cleared after review
      </Badge>,
      `The Hyperlynx team looked at the flagged moments${
        p.reviewedAt ? ` on ${day(p.reviewedAt)}` : ""
      } and cleared them. ${forJob ? "Your scores count as usual." : "Your score and badge count as usual."}`
    )
  }
  if (p.review === "upheld") {
    return line(<Badge dot>Flags upheld</Badge>, "The Hyperlynx team reviewed this interview.")
  }
  switch (p.summary) {
    case "clear":
      return line(
        <Badge tone="accent" dot>
          Clear
        </Badge>,
        "Nothing unusual was noted."
      )
    case "minor":
      return line(
        <Badge dot>Minor flags</Badge>,
        `A few short moments were noted. They don't affect your ${forJob ? "scores" : "score or badge"}.`
      )
    case "needs_review":
      return line(
        <Badge tone="warning" dot>
          Under review
        </Badge>,
        `${
          watched
            ? "Some moments need a person to look at them."
            : "The camera checks didn't run in your browser, so a person watches the recording instead."
        } ${
          forJob
            ? "Until the Hyperlynx team has reviewed it, the company sees that it's under review."
            : "Until the Hyperlynx team has reviewed it, the Lynx Verified badge waits and recruiters see that it's under review."
        } A flag never fails you on its own; the decision shows here.`
      )
    default:
      return line(<Badge dot>Not checked</Badge>, "This interview wasn't proctored.")
  }
}

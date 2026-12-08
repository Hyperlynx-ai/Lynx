import type { Metadata } from "next"
import Link from "next/link"

import {
  INTEGRITY_REVIEWS,
  INTEGRITY_SUMMARIES,
  INTERVIEW_TRACKS,
  type ProctoringCheck,
} from "@lynx/shared/interviews"
import { Badge } from "@lynx/ui/components/badge"
import { Button } from "@lynx/ui/components/button"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { Panel } from "@lynx/ui/components/panel"
import { EmptyState } from "@lynx/ui/components/states"

import { IntegrityReviewControls, ReviewPlayer } from "@/components/admin/interview-review"
import { getInterviewToReview } from "@/lib/interviews/admin-api"
import { clock, day } from "@/lib/interviews/copy"

export const metadata: Metadata = { title: "Admin · Interview review" }

type Props = { params: Promise<{ id: string }> }

const CHECKS: Record<ProctoringCheck, string> = {
  face: "faces and where they look",
  phone: "phones",
  tab: "the tab and other windows",
  fullscreen: "full screen",
}

const breadcrumb = (
  <p className="text-small text-text-secondary">
    <Link href="/admin/interviews" className="hover:text-text-primary">
      Interview reviews
    </Link>{" "}
    / Interview
  </p>
)

/**
 * One proctored interview to review (chunk 5.6): the recording with each
 * flagged moment one click away, the pictures, what the browser could check,
 * the transcript, and the decision.
 */
export default async function AdminInterviewPage({ params }: Props) {
  const { id } = await params
  const { data, status } = /^[0-9a-f-]{36}$/i.test(id)
    ? await getInterviewToReview(id)
    : { data: null, status: 404 }

  if (!data) {
    return (
      <div className="flex max-w-4xl flex-col gap-gap-md">
        {breadcrumb}
        <Headline as="h1" size="title" title="Interview review" />
        {status === 404 ? (
          <EmptyState
            title="This interview isn't proctored or doesn't exist."
            description="The review queue lists every interview that needs a decision."
            action={
              <Button asChild variant="heroSecondary">
                <Link href="/admin/interviews">See the queue</Link>
              </Button>
            }
          />
        ) : (
          <Notice tone="error" title="Couldn't load the interview">
            The API didn&apos;t answer (HTTP {status}). Try again in a moment.
          </Notice>
        )}
      </div>
    )
  }

  const i = data.interview
  const p = i.proctoring
  const name = i.candidate.name ?? i.candidate.email ?? "Deleted account"
  const facts = [
    `${INTERVIEW_TRACKS[i.track]} verification`,
    i.endedAt ? day(i.endedAt) : null,
    i.durationS !== null ? `${Math.max(1, Math.round(i.durationS / 60))} min` : null,
  ].filter(Boolean)
  const missing = (["face", "phone", "tab"] as const).filter((c) => !p.checks.includes(c))

  return (
    <div className="flex max-w-4xl flex-col gap-gap-md">
      {breadcrumb}
      <Headline as="h1" size="title" title={name} lede={facts.join(" · ")} />
      <p className="flex flex-wrap items-center gap-2">
        {i.review ? (
          <Badge tone={i.review === "cleared" ? "accent" : "neutral"} dot>
            {INTEGRITY_REVIEWS[i.review]}
            {i.reviewedAt ? ` ${day(i.reviewedAt)}` : ""}
          </Badge>
        ) : (
          <Badge tone={i.integrity === "needs_review" ? "warning" : "neutral"} dot>
            {INTEGRITY_SUMMARIES[i.integrity]}
          </Badge>
        )}
        {i.score !== null ? (
          <Badge>
            Score <span className="ml-1 font-mono tabular">{i.score}</span>
          </Badge>
        ) : (
          <Badge>Not scored yet</Badge>
        )}
      </p>

      <section aria-labelledby="moments-heading" className="flex flex-col gap-gap-sm">
        <h2 id="moments-heading" className="mt-4 text-heading text-text-primary">
          Flagged moments
        </h2>
        <p className="max-w-[62ch] text-body text-text-secondary">
          {p.checks.length
            ? `The browser watched ${p.checks.map((c) => CHECKS[c]).join(", ")}.`
            : "Proctoring never started in the candidate's browser."}
          {missing.length && p.checks.length
            ? ` It couldn't watch ${missing.map((c) => CHECKS[c]).join(" or ")}, so the recording is the only record of that.`
            : ""}{" "}
          Times are from the start of the recording; flags are hints, not proof.
        </p>
        {i.recording?.status !== "ready" ? (
          <Notice title="No recording to watch">
            {i.recording?.status === "deleted"
              ? "The recording was deleted after its retention period."
              : i.recording?.status === "uploading"
                ? "The recording is still uploading from the candidate's browser."
                : "The recording didn't upload."}{" "}
            Decide from the pictures and the transcript, or clear the flags if there isn&apos;t
            enough to go on.
          </Notice>
        ) : null}
        <ReviewPlayer url={i.recording?.url ?? null} moments={p.moments} />
        {p.moments.length === 0 ? (
          <p className="text-body text-text-secondary">No moments were flagged.</p>
        ) : null}
      </section>

      <Panel aria-labelledby="decision-heading" className="flex flex-col gap-gap-sm">
        <h2 id="decision-heading" className="text-heading text-text-primary">
          Decision
        </h2>
        <p className="max-w-[62ch] text-body text-text-secondary">
          Clearing gives the badge if the score earns it, and recruiters see &ldquo;cleared after
          review&rdquo;. Upholding means no badge and nothing shared; the candidate reads your note
          and can retake after the usual wait.
        </p>
        {i.review === "upheld" && i.reviewNote ? (
          <p className="max-w-[62ch] bg-neutral-tint p-4 text-body text-text-primary">
            {i.reviewNote}
          </p>
        ) : null}
        <IntegrityReviewControls id={i.id} review={i.review} />
      </Panel>

      <section aria-labelledby="transcript-heading" className="flex flex-col gap-gap-sm">
        <h2 id="transcript-heading" className="mt-4 text-heading text-text-primary">
          Transcript
        </h2>
        {i.transcript.length === 0 ? (
          <p className="text-body text-text-secondary">Nothing was said.</p>
        ) : (
          <details className="group">
            <summary className="cursor-pointer text-label text-text-primary">
              Show the transcript ({i.transcript.length} lines)
            </summary>
            <ol className="mt-gap-sm flex flex-col border-t border-border">
              {i.transcript.map((line, n) => (
                <li
                  key={n}
                  className="grid gap-x-gap-sm gap-y-1 border-b border-border-subtle py-3 md:grid-cols-[4rem_7rem_1fr]"
                >
                  <span className="font-mono text-mono text-text-secondary tabular">
                    {clock(line.at)}
                  </span>
                  <span className="text-label text-text-primary">
                    {line.role === "interviewer" ? "Lynx" : "Candidate"}
                  </span>
                  <p className="min-w-0 text-body [overflow-wrap:anywhere] text-text-secondary">
                    {line.text}
                  </p>
                </li>
              ))}
            </ol>
          </details>
        )}
      </section>
    </div>
  )
}

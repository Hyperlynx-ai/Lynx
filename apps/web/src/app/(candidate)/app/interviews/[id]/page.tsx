import type { Metadata } from "next"
import Link from "next/link"

import { isProctored, isRecorded } from "@lynx/shared/interviews"
import { Badge } from "@lynx/ui/components/badge"
import { Button } from "@lynx/ui/components/button"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { Panel } from "@lynx/ui/components/panel"
import { EmptyState } from "@lynx/ui/components/states"

import { IntegrityPanel } from "@/components/interviews/integrity-panel"
import { RecordingPanel } from "@/components/interviews/recording-panel"
import { ScoreRunner } from "@/components/interviews/score-runner"
import { ScorecardView } from "@/components/interviews/scorecard"
import { SharingChoices } from "@/components/interviews/sharing-choices"
import { getApplyContext } from "@/lib/applications/api"
import { getInterview } from "@/lib/interviews/api"
import { clock, day, interviewTitle, STATUS_TONES, statusLabel } from "@/lib/interviews/copy"

export const metadata: Metadata = { title: "Interview" }

type Props = { params: Promise<{ id: string }> }

const breadcrumb = (
  <p className="text-small text-text-secondary">
    <Link href="/app/interviews" className="hover:text-text-primary">
      Interviews
    </Link>{" "}
    / Interview
  </p>
)

/**
 * One interview: what it was, how it ended, Lynx's scorecard (5.4), the
 * recording and sharing choices of a verification interview (5.5), what
 * proctoring noted (5.6), the way back to the application for a job
 * interview (5.7), and the transcript (5.2).
 */
export default async function InterviewPage({ params }: Props) {
  const { id } = await params
  const { data, status } = /^[0-9a-f-]{36}$/i.test(id)
    ? await getInterview(id)
    : { data: null, status: 404 }

  if (!data) {
    return (
      <div className="flex max-w-4xl flex-col gap-gap-md">
        {breadcrumb}
        <Headline as="h1" size="title" title="Interview" />
        {status === 404 ? (
          <EmptyState
            title="This interview doesn't exist."
            description="Your interviews page lists every interview you've had."
            action={
              <Button asChild variant="heroSecondary">
                <Link href="/app/interviews">See your interviews</Link>
              </Button>
            }
          />
        ) : (
          <Notice tone="error" title="Couldn't load the interview">
            The service didn&apos;t answer (HTTP {status}). Try again in a moment.
          </Notice>
        )}
      </div>
    )
  }

  const i = data.interview
  const upheld = i.verificationHold === "upheld"
  const ended = i.status === "completed" || i.status === "abandoned"
  // A job interview (5.7) unlocks the application once it ended, until it was sent.
  const applied =
    i.kind === "job" && i.job?.jobId
      ? Boolean((await getApplyContext(i.job.jobId)).data?.existing)
      : false
  const applyHref =
    i.kind === "job" && i.job?.jobId && ended && i.startedAt && !applied
      ? `/app/opportunities/${i.job.jobId}/apply`
      : null
  const facts = [
    day(i.createdAt),
    i.durationS !== null ? `${Math.max(1, Math.round(i.durationS / 60))} min` : null,
  ].filter(Boolean)

  return (
    <div className="flex max-w-4xl flex-col gap-gap-md">
      {breadcrumb}
      <Headline
        as="h1"
        size="title"
        title={interviewTitle(i)}
        lede={[i.job?.company, ...facts].filter(Boolean).join(" · ")}
        className="[overflow-wrap:anywhere]"
      />
      <p className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONES[i.status]} dot>
          {statusLabel(i.status)}
        </Badge>
        {i.kind === "verification" ? (
          <Badge>{i.shareResults && !upheld ? "Shared with recruiters" : "Not shared"}</Badge>
        ) : i.kind === "job" ? (
          <Badge>{applied ? "Sent with your application" : "Goes with your application"}</Badge>
        ) : (
          <Badge>Private</Badge>
        )}
      </p>
      {applyHref ? (
        <Panel className="flex flex-col gap-gap-sm">
          <h2 className="text-heading text-text-primary">Continue your application</h2>
          <p className="max-w-[62ch] text-body text-text-secondary">
            {i.job?.company ?? "The company"} sees your scores and the integrity summary when you
            apply. Your transcript, recording and Lynx&apos;s coaching stay with you.
          </p>
          <Button asChild className="self-start">
            <Link href={applyHref}>Continue your application</Link>
          </Button>
        </Panel>
      ) : null}

      {ended ? (
        <section aria-labelledby="scorecard-heading" className="flex flex-col gap-gap-sm">
          <h2 id="scorecard-heading" className="mt-4 text-heading text-text-primary">
            Scorecard
          </h2>
          {i.scoreStatus === "done" && i.scorecard ? (
            <ScorecardView
              scorecard={i.scorecard}
              track={i.track}
              kind={i.kind}
              verifiedUntil={i.verifiedUntil}
              shared={i.shareResults}
              hold={i.verificationHold}
            />
          ) : i.scoreStatus === "skipped" ? (
            <EmptyState
              title="Too short to score."
              description="Lynx scores an interview once you've answered at least two questions. Your next interview gets a scorecard."
            />
          ) : (
            <ScoreRunner interviewId={i.id} status={i.scoreStatus} />
          )}
        </section>
      ) : null}

      {isRecorded(i.kind) && i.status !== "created" ? (
        <section aria-labelledby="recording-heading" className="flex flex-col gap-gap-sm">
          <h2 id="recording-heading" className="mt-4 text-heading text-text-primary">
            Recording
          </h2>
          <RecordingPanel recording={i.recording} shared={i.shareResults && i.shareRecording} />
        </section>
      ) : null}

      {/* Interviews from before proctoring (5.6) have no summary and no section. */}
      {isProctored(i.kind) && i.proctoring && (i.proctoring.summary || i.status === "live") ? (
        <section aria-labelledby="integrity-heading" className="flex flex-col gap-gap-sm">
          <h2 id="integrity-heading" className="mt-4 text-heading text-text-primary">
            Integrity
          </h2>
          <IntegrityPanel
            proctoring={i.proctoring}
            live={i.status === "live"}
            forJob={i.kind === "job"}
          />
        </section>
      ) : null}

      {i.kind === "verification" ? (
        <section aria-labelledby="sharing-heading" className="flex flex-col gap-gap-sm">
          <h2 id="sharing-heading" className="mt-4 text-heading text-text-primary">
            Sharing
          </h2>
          <SharingChoices
            interviewId={i.id}
            shareResults={i.shareResults}
            shareRecording={i.shareRecording}
          />
        </section>
      ) : null}

      <section aria-labelledby="transcript-heading" className="flex flex-col gap-gap-sm">
        <h2 id="transcript-heading" className="mt-4 text-heading text-text-primary">
          Transcript
        </h2>
        {i.transcript.length === 0 ? (
          <EmptyState
            title={
              i.status === "created" || i.status === "live"
                ? "The transcript isn't ready yet."
                : "Nothing was said in this interview."
            }
            description={
              i.status === "created" || i.status === "live"
                ? "It appears here a minute after the interview ends."
                : "Start a new interview from your interviews page."
            }
          />
        ) : (
          <>
            <p className="text-body text-text-secondary">
              Written from speech by the AI, so a word here and there may be wrong.
            </p>
            <ol className="flex flex-col border-t border-border">
              {i.transcript.map((line, n) => (
                <li
                  key={n}
                  className="grid gap-x-gap-sm gap-y-1 border-b border-border-subtle py-3 md:grid-cols-[4rem_5rem_1fr]"
                >
                  <span className="font-mono text-mono text-text-secondary tabular">
                    {clock(line.at)}
                  </span>
                  <span className="text-label text-text-primary">
                    {line.role === "interviewer" ? "Lynx" : "You"}
                  </span>
                  <p className="min-w-0 text-body [overflow-wrap:anywhere] text-text-secondary">
                    {line.text}
                  </p>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
    </div>
  )
}

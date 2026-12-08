import type { Metadata } from "next"
import Link from "next/link"

import {
  CHOOSABLE_TRACKS,
  INTERVIEW_KINDS,
  INTERVIEW_MINUTES,
  INTERVIEW_TRACKS,
  PRACTICE_PER_DAY,
} from "@lynx/shared/interviews"
import { Badge } from "@lynx/ui/components/badge"
import { Button } from "@lynx/ui/components/button"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { Panel } from "@lynx/ui/components/panel"
import { EmptyState } from "@lynx/ui/components/states"

import { ChoiceCard } from "@/components/interviews/choice-card"
import { getMyInterviews } from "@/lib/interviews/api"
import {
  clock,
  day,
  fromNow,
  KIND_DESCRIPTIONS,
  STATUS_TONES,
  statusLabel,
  TRACK_DESCRIPTIONS,
} from "@/lib/interviews/copy"
import {
  nextPracticeAt,
  nextVerificationAt,
  openInterview,
  practiceLeft,
} from "@/lib/interviews/limits"

export const metadata: Metadata = { title: "Interviews" }

/** Pages render per request, so this is the time of the request. */
const requestTime = () => Date.now()

const plural = (n: number, one: string, many: string) =>
  new Intl.PluralRules("en-GB").select(n) === "one" ? one : many

/** Interviews with Lynx: start one, and the ones done so far (roadmap 5.2). */
export default async function InterviewsPage() {
  const { data, status } = await getMyInterviews()
  const rows = data?.interviews ?? []
  const now = requestTime()
  const left = practiceLeft(rows, now)
  const practiceAgain = nextPracticeAt(rows, now)
  const verifyAgain = nextVerificationAt(rows, now)
  const open = openInterview(rows, now)
  const canPractise = left > 0
  const canVerify = verifyAgain === null

  return (
    <div className="flex max-w-6xl flex-col gap-gap-md">
      <Headline
        as="h1"
        size="title"
        title="Interviews"
        lede={`Talk with Lynx, our AI interviewer, for about ${INTERVIEW_MINUTES} minutes, by voice with your camera on. Practise privately, or take a verification interview recruiters can see. To practise for one job, open it from your opportunities.`}
      />

      {!data ? (
        <Notice tone="error" title="Couldn't load your interviews">
          {status === 503
            ? "Interviews aren't switched on yet. Try again later."
            : `The service didn't answer (HTTP ${status}). Try again in a moment.`}
        </Notice>
      ) : null}
      {data?.verified ? (
        <p className="flex flex-wrap items-center gap-x-gap-sm gap-y-2">
          <Badge tone="accent" dot>
            Lynx Verified
          </Badge>
          <span className="text-body text-text-secondary">
            Score{" "}
            <span className="font-mono text-mono text-text-primary tabular">
              {data.verified.score}
            </span>{" "}
            from your{" "}
            <Link
              href={`/app/interviews/${data.verified.interviewId}`}
              className="text-text-primary underline-offset-4 hover:underline"
            >
              verification interview
            </Link>
            , valid until {day(data.verified.until)}.
          </span>
        </p>
      ) : null}
      {open ? (
        <Notice title="An interview is still open">
          It closes within a few minutes if nobody is in it. Then you can start a new one.
        </Notice>
      ) : null}

      <Panel aria-labelledby="start-heading" className="flex flex-col gap-gap-md">
        <h2 id="start-heading" className="text-heading text-text-primary">
          Start an interview
        </h2>
        <form action="/app/interviews/new" method="get" className="flex flex-col gap-gap-md">
          <fieldset className="flex flex-col gap-gap-sm">
            <legend className="mb-3 text-label text-text-primary">Kind</legend>
            <div className="grid gap-gap-sm md:grid-cols-2">
              <ChoiceCard
                name="kind"
                value="practice"
                defaultChecked={canPractise}
                disabled={!canPractise}
                label={INTERVIEW_KINDS.practice}
                description={KIND_DESCRIPTIONS.practice}
                note={
                  canPractise
                    ? `${left} of ${PRACTICE_PER_DAY} left today`
                    : `Next one ${practiceAgain ? fromNow(practiceAgain, now) : "tomorrow"}`
                }
              />
              <ChoiceCard
                name="kind"
                value="verification"
                defaultChecked={!canPractise && canVerify}
                disabled={!canVerify}
                label={INTERVIEW_KINDS.verification}
                description={KIND_DESCRIPTIONS.verification}
                note={verifyAgain ? `Available again on ${day(verifyAgain)}` : undefined}
              />
            </div>
          </fieldset>
          <fieldset className="flex flex-col gap-gap-sm">
            <legend className="mb-3 text-label text-text-primary">Track</legend>
            <div className="grid gap-gap-sm md:grid-cols-2">
              {CHOOSABLE_TRACKS.map((track, i) => (
                <ChoiceCard
                  key={track}
                  name="track"
                  value={track}
                  defaultChecked={i === 0}
                  label={INTERVIEW_TRACKS[track]}
                  description={TRACK_DESCRIPTIONS[track]}
                />
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-center gap-gap-md">
            <Button type="submit" variant="heroPrimary" disabled={!canPractise && !canVerify}>
              Set up interview
            </Button>
            <p className="text-small text-text-secondary">
              Next: what Lynx sees and hears, then a camera and microphone check.
            </p>
          </div>
        </form>
      </Panel>

      <section aria-labelledby="past-heading" className="flex flex-col gap-gap-sm">
        <h2 id="past-heading" className="text-heading text-text-primary">
          Your interviews
        </h2>
        {data && rows.length === 0 ? (
          <EmptyState
            title="No interviews yet."
            description="Start with a practice interview to hear how Lynx asks questions."
          />
        ) : rows.length > 0 ? (
          <>
            <p className="text-small text-text-secondary">
              <span className="tabular">{rows.length}</span>{" "}
              {plural(rows.length, "interview", "interviews")}
            </p>
            <div className="overflow-x-auto border border-border">
              <table className="w-full min-w-[40rem] text-left">
                <thead>
                  <tr className="border-b border-border">
                    <th
                      scope="col"
                      className="px-4 py-3 text-small font-normal text-text-secondary"
                    >
                      Interview
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-small font-normal text-text-secondary"
                    >
                      Date
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-small font-normal text-text-secondary"
                    >
                      Status
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-right text-small font-normal text-text-secondary"
                    >
                      Score
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-right text-small font-normal text-text-secondary"
                    >
                      Length
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr
                      key={r.id}
                      className="border-b border-border-subtle last:border-b-0 hover:bg-neutral-tint"
                    >
                      <td className="max-w-[24rem] px-4 py-3 text-body [overflow-wrap:anywhere]">
                        <Link
                          href={`/app/interviews/${r.id}`}
                          className="text-text-primary underline-offset-4 hover:underline"
                        >
                          {r.job ? r.job.title : INTERVIEW_TRACKS[r.track]}
                        </Link>
                        <span className="text-text-secondary">
                          {" · "}
                          {INTERVIEW_KINDS[r.kind]}
                          {r.job?.company ? ` · ${r.job.company}` : null}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-body whitespace-nowrap text-text-secondary">
                        {day(r.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={STATUS_TONES[r.status]} dot>
                          {statusLabel(r.status)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-mono text-text-primary tabular">
                        {r.score !== null ? r.score : null}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-mono text-text-secondary tabular">
                        {r.durationS !== null ? clock(r.durationS) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </section>
    </div>
  )
}

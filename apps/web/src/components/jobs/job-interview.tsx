import Link from "next/link"

import { INTERVIEW_MINUTES, type InterviewStatus, PRACTICE_PER_DAY } from "@lynx/shared/interviews"
import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"

import { isOpenStatus, jobInterviewHref } from "@/lib/interviews/copy"

export type JobInterviewState = { id: string; status: InterviewStatus; taken: boolean } | null

const textLink =
  "self-start border-b border-border py-1 text-label text-text-primary transition-colors duration-200 ease-standard hover:border-accent"

/**
 * The Lynx interview an affiliated job asks for before applying (5.7, owner
 * 2026-12-09: interview, then apply). One try per job; one that broke on our
 * side can be taken again. The one action on the card: take it, or apply.
 */
export function JobInterviewStep({
  jobId,
  company,
  interview,
}: {
  jobId: string
  company: string
  interview: JobInterviewState
}) {
  if (interview?.taken) {
    return (
      <>
        <p className="text-body text-text-secondary">
          You took the Lynx interview. {company} sees your scores and integrity summary with your
          application.
        </p>
        <Button asChild className="self-start">
          <Link href={`/app/opportunities/${jobId}/apply`}>Apply now</Link>
        </Button>
        <Link href={`/app/interviews/${interview.id}`} className={textLink}>
          See your interview
        </Link>
      </>
    )
  }
  if (interview && isOpenStatus(interview.status)) {
    return (
      <Notice title="Your Lynx interview is still open">
        It closes within a few minutes if nobody is in it.{" "}
        <Link href={`/app/interviews/${interview.id}`} className="text-text-primary underline">
          See your interview
        </Link>
      </Notice>
    )
  }
  return (
    <>
      {interview?.status === "failed" ? (
        <p className="text-body text-text-secondary">
          Your last interview broke on our side, so you can take it again.
        </p>
      ) : null}
      <Button asChild className="self-start">
        <Link href={jobInterviewHref(jobId, "job")}>Take the Lynx interview</Link>
      </Button>
    </>
  )
}

/** Practising for any job in the feed with Lynx (5.7): private, like any practice interview. */
export function PracticeForJob({ jobId }: { jobId: string }) {
  return (
    <>
      <h2 className="text-heading text-text-primary">Practise for this job</h2>
      <p className="text-body text-text-secondary">
        A private Lynx interview built from this job&apos;s description and your CV. About{" "}
        {INTERVIEW_MINUTES} minutes; it counts as one of your {PRACTICE_PER_DAY} practice interviews
        a day.
      </p>
      <Button asChild variant="heroSecondary" className="self-start">
        <Link href={jobInterviewHref(jobId, "practice")}>Start a practice interview</Link>
      </Button>
    </>
  )
}

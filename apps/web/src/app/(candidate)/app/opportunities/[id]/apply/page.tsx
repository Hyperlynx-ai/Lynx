import type { Metadata } from "next"
import Link from "next/link"

import { CANDIDATE_STAGES } from "@lynx/shared/applications"
import { INTERVIEW_MINUTES } from "@lynx/shared/interviews"
import { Button } from "@lynx/ui/components/button"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { Panel } from "@lynx/ui/components/panel"
import { EmptyState } from "@lynx/ui/components/states"

import { ApplyForm } from "@/components/applications/apply-form"
import { JobInterviewStep } from "@/components/jobs/job-interview"
import { getApplyContext } from "@/lib/applications/api"

export const metadata: Metadata = { title: "Apply" }

type Props = { params: Promise<{ id: string }> }

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
})

const toApplications = (
  <Button asChild variant="heroSecondary">
    <Link href="/app/applications">See your applications</Link>
  </Button>
)

/**
 * Applying to an affiliated job on Hyperlynx (roadmap 4.3); a job that asks
 * for a Lynx interview needs it first, and its scores go with the
 * application (5.7).
 */
export default async function ApplyPage({ params }: Props) {
  const { id } = await params
  const { data, status } = /^[0-9a-f-]{36}$/i.test(id)
    ? await getApplyContext(id)
    : { data: null, status: 404 }

  const breadcrumb = (
    <p className="text-small text-text-secondary">
      <Link href="/app/opportunities" className="hover:text-text-primary">
        Opportunities
      </Link>{" "}
      /{" "}
      <Link href={`/app/opportunities/${id}`} className="hover:text-text-primary">
        Job
      </Link>{" "}
      / Apply
    </p>
  )

  let body: React.ReactNode
  if (!data) {
    body =
      status === 404 ? (
        <EmptyState
          title="You can't apply for this job on Hyperlynx."
          description="It was closed, or it's a job you apply for on its source."
        />
      ) : (
        <Notice tone="error" title="Couldn't load the job">
          The service didn&apos;t answer (HTTP {status}). Try again in a moment.
        </Notice>
      )
  } else if (data.existing) {
    body = (
      <EmptyState
        title={
          data.existing.withdrawn
            ? "You withdrew your application for this job."
            : `You applied on ${dateFormat.format(new Date(data.existing.createdAt))}.`
        }
        description={
          data.existing.withdrawn
            ? "A job takes one application per person."
            : `Status: ${CANDIDATE_STAGES[data.existing.stage]}.`
        }
        action={toApplications}
      />
    )
  } else if (!data.job.open) {
    body = (
      <EmptyState
        title="This job stopped taking applications."
        description="Your opportunities have more like it."
      />
    )
  } else if (data.job.requireInterview && !data.jobInterview?.taken) {
    body = (
      <Panel className="flex flex-col gap-gap-sm">
        <h2 className="text-heading text-text-primary">Take the Lynx interview first</h2>
        <p className="max-w-[62ch] text-body text-text-secondary">
          {data.job.company} asks for a short interview with Lynx before you apply: about{" "}
          {INTERVIEW_MINUTES}
          minutes, recorded and proctored, and one try. They see your scores and integrity summary
          with your application.
        </p>
        <JobInterviewStep jobId={id} company={data.job.company} interview={data.jobInterview} />
      </Panel>
    )
  } else if (data.cvVersions.length === 0) {
    body = (
      <EmptyState
        title="Upload your CV first."
        description="Lynx reads it, and you choose which version each company sees."
        action={
          <Button asChild variant="heroSecondary">
            <Link href="/app/cv">Upload your CV</Link>
          </Button>
        }
      />
    )
  } else {
    body = (
      <Panel>
        <ApplyForm
          jobId={id}
          company={data.job.company}
          questions={data.job.screeningQuestions}
          cvVersions={data.cvVersions}
        />
      </Panel>
    )
  }

  return (
    <div className="flex max-w-3xl flex-col gap-gap-lg">
      <div className="flex flex-col gap-2">
        {breadcrumb}
        <Headline
          as="h1"
          size="title"
          title={data ? `Apply for ${data.job.title}` : "Apply"}
          lede={
            data
              ? `${data.job.company} reviews applications on Hyperlynx. You'll see every update on your applications page.`
              : undefined
          }
          className="[overflow-wrap:anywhere]"
        />
      </div>
      {data?.job.requireInterview && data.jobInterview?.taken && data.job.open && !data.existing ? (
        <Notice title="Your Lynx interview goes with this application">
          {data.job.company} sees your overall score, your skill scores and the integrity summary.
          Never the transcript, the recording or Lynx&apos;s coaching.{" "}
          <Link
            href={`/app/interviews/${data.jobInterview.id}`}
            className="text-text-primary underline"
          >
            See your interview
          </Link>
        </Notice>
      ) : null}
      {body}
    </div>
  )
}

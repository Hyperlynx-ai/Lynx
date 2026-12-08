import type { Metadata } from "next"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"

import { CANDIDATE_STAGES, STAGE_TONES } from "@lynx/shared/applications"
import { JOB_TYPES, MATCH_LABELS } from "@lynx/shared/jobs"
import { Badge } from "@lynx/ui/components/badge"
import { Button } from "@lynx/ui/components/button"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { EmptyState } from "@lynx/ui/components/states"

import { JobInterviewStep, PracticeForJob } from "@/components/jobs/job-interview"
import { ApplyingFacts, JobView } from "@/components/jobs/job-view"
import { place, postedAgo, sourceCredit } from "@/components/opportunities/opportunity-card"
import { SaveControls } from "@/components/opportunities/save-controls"
import { getApplyContext } from "@/lib/applications/api"
import { getOpportunity } from "@/lib/opportunities/api"

export const metadata: Metadata = { title: "Opportunity" }

type Props = { params: Promise<{ id: string }> }

const deadlineFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
})

const MATCH_TONE = { strong: "accent", good: "neutral", partial: "neutral" } as const

const breadcrumb = (
  <>
    <Link href="/app/opportunities" className="hover:text-text-primary">
      Opportunities
    </Link>{" "}
    / Job
  </>
)

/**
 * One job's page: the full description, applying (on Hyperlynx for
 * affiliated jobs, after the Lynx interview when the job asks for one), and
 * practising for the job with Lynx (5.7).
 */
export default async function OpportunityPage({ params }: Props) {
  const { id } = await params
  const { data, status } = /^[0-9a-f-]{36}$/i.test(id)
    ? await getOpportunity(id)
    : { data: null, status: 404 }

  if (!data) {
    return (
      <div className="flex max-w-4xl flex-col gap-gap-lg">
        <p className="text-small text-text-secondary">{breadcrumb}</p>
        <Headline as="h1" size="title" title="Opportunity" />
        {status === 404 ? (
          <EmptyState
            title="This job is no longer open."
            description="It was closed or reached its apply-by date. Your opportunities have more like it."
            action={
              <Button asChild variant="heroSecondary">
                <Link href="/app/opportunities">See your opportunities</Link>
              </Button>
            }
          />
        ) : (
          <Notice tone="error" title="Couldn't load the job">
            The service didn&apos;t answer (HTTP {status}). Try again in a moment.
          </Notice>
        )}
      </div>
    )
  }

  const { job, affiliated } = data
  const applyContext = affiliated ? (await getApplyContext(job.id)).data : null
  const existing = applyContext?.existing
  const posted = postedAgo(job.postedAt)
  const chips = [
    job.employmentType ? JOB_TYPES[job.employmentType as keyof typeof JOB_TYPES] : null,
    job.salaryText,
    posted ? `Posted ${posted}` : null,
    job.deadline ? `Apply by ${deadlineFormat.format(new Date(job.deadline))}` : null,
  ].filter((chip): chip is string => Boolean(chip))
  const label = job.match?.label

  return (
    <JobView
      breadcrumb={breadcrumb}
      title={job.title}
      company={job.company}
      place={place(job)}
      badges={
        <>
          {label ? (
            <Badge tone={MATCH_TONE[label]} dot>
              {MATCH_LABELS[label]}
            </Badge>
          ) : null}
          {job.isAffiliated ? <Badge tone="accent">Affiliated</Badge> : null}
        </>
      }
      chips={chips}
      reason={job.match?.reason}
      description={job.description}
      noDescription={
        <p className="max-w-[70ch] text-body text-text-secondary">
          The full description is on {sourceCredit(job.source)}.
        </p>
      }
      actions={<SaveControls jobId={job.id} title={job.title} saved={job.saved} />}
      practice={<PracticeForJob jobId={job.id} />}
      about={affiliated?.company}
      applying={
        affiliated ? (
          <>
            <h2 className="text-heading text-text-primary">Apply on Hyperlynx</h2>
            <p className="text-body text-text-secondary">
              {affiliated.company.name} posted this job on Hyperlynx and reviews applications here.
            </p>
            {existing ? (
              <>
                <p className="flex flex-wrap items-center gap-2 text-body text-text-secondary">
                  {existing.withdrawn ? (
                    <Badge>Withdrawn</Badge>
                  ) : (
                    <Badge tone={STAGE_TONES[existing.stage]} dot>
                      {CANDIDATE_STAGES[existing.stage]}
                    </Badge>
                  )}
                  You applied{" "}
                  <span className="font-mono text-mono tabular">
                    {deadlineFormat.format(new Date(existing.createdAt))}
                  </span>
                </p>
                <Link
                  href="/app/applications"
                  className="self-start border-b border-border py-1 text-label text-text-primary transition-colors duration-200 ease-standard hover:border-accent"
                >
                  See your applications
                </Link>
              </>
            ) : (
              <>
                <ApplyingFacts
                  questions={affiliated.screeningQuestions}
                  requireInterview={affiliated.requireInterview}
                />
                {affiliated.requireInterview ? (
                  <JobInterviewStep
                    jobId={job.id}
                    company={affiliated.company.name}
                    interview={applyContext?.jobInterview ?? null}
                  />
                ) : (
                  <Button asChild className="self-start">
                    <Link href={`/app/opportunities/${job.id}/apply`}>Apply now</Link>
                  </Button>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <h2 className="text-heading text-text-primary">Apply</h2>
            <p className="text-body text-text-secondary">
              You apply on {sourceCredit(job.source)}.
            </p>
            <Button asChild className="self-start">
              <a href={job.url} target="_blank" rel="noopener noreferrer">
                Apply on source
                <ArrowUpRight aria-hidden="true" className="size-4" />
              </a>
            </Button>
          </>
        )
      }
    />
  )
}

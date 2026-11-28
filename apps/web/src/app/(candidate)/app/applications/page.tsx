import type { Metadata } from "next"
import Link from "next/link"

import { CANDIDATE_STAGES, STAGE_TONES } from "@lynx/shared/applications"
import { Badge } from "@lynx/ui/components/badge"
import { Button } from "@lynx/ui/components/button"
import { Card } from "@lynx/ui/components/card"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { EmptyState } from "@lynx/ui/components/states"

import { WithdrawButton } from "@/components/applications/withdraw-button"
import { postedAgo } from "@/components/opportunities/opportunity-card"
import { CompanyLogo } from "@/components/recruiter/company-logo"
import { getMyApplications, type MyApplication } from "@/lib/applications/api"

export const metadata: Metadata = { title: "Applications" }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

/** What each stage means for the candidate, in one line. */
function status(a: MyApplication) {
  if (a.withdrawnAt) return "You withdrew this application."
  switch (a.stage) {
    case "shortlisted":
      return `${a.job.company} shortlisted you. They may contact you by email or phone.`
    case "hired":
      return `${a.job.company} marked you as hired. Look out for their message.`
    case "rejected":
      return `${a.job.company} decided not to move forward this time.`
    default:
      return `${a.job.company} is reviewing applications.`
  }
}

/** The candidate's applications to affiliated jobs and where each stands (roadmap 4.3). */
export default async function ApplicationsPage({ searchParams }: Props) {
  const applied = (await searchParams).applied === "1"
  const { data, status: code } = await getMyApplications()
  const count = data?.applications.length ?? 0

  return (
    <div className="flex max-w-6xl flex-col gap-gap-md">
      <Headline
        as="h1"
        size="title"
        title="Applications"
        lede="Jobs you applied for on Hyperlynx, and where each one stands."
      />
      {applied ? (
        <Notice tone="success">Application sent. Updates from the company show here.</Notice>
      ) : null}
      {!data ? (
        <Notice tone="error" title="Couldn't load your applications">
          The service didn&apos;t answer (HTTP {code}). Try again in a moment.
        </Notice>
      ) : count === 0 ? (
        <EmptyState
          title="No applications yet."
          description="Jobs marked Affiliated take applications right here on Hyperlynx."
          action={
            <Button asChild variant="heroSecondary">
              <Link href="/app/opportunities?affiliated=1">Find affiliated jobs</Link>
            </Button>
          }
        />
      ) : (
        <>
          <p className="text-small text-text-secondary">
            <span className="tabular">{count}</span>{" "}
            {new Intl.PluralRules("en-GB").select(count) === "one" ? "application" : "applications"}
          </p>
          <ul className="grid gap-4 md:grid-cols-2">
            {data.applications.map((a) => (
              <li key={a.id} className="flex">
                <Card className="w-full gap-4">
                  <p className="flex min-h-6 flex-wrap items-center gap-2">
                    {a.withdrawnAt ? (
                      <Badge>Withdrawn</Badge>
                    ) : (
                      <Badge tone={STAGE_TONES[a.stage]} dot>
                        {CANDIDATE_STAGES[a.stage]}
                      </Badge>
                    )}
                  </p>
                  <div className="flex items-start gap-gap-sm">
                    <CompanyLogo name={a.job.company} logoUrl={a.job.companyLogoUrl} size="sm" />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <h2 className="line-clamp-2 text-heading [overflow-wrap:anywhere] text-text-primary">
                        {a.job.title}
                      </h2>
                      <p className="text-body [overflow-wrap:anywhere] text-text-secondary">
                        {a.job.company}
                      </p>
                    </div>
                  </div>
                  <p className="text-body text-text-secondary">{status(a)}</p>
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-gap-sm pt-1">
                    <p className="text-small text-text-secondary">
                      Applied {postedAgo(a.createdAt)}
                      {a.job.open ? "" : " · job closed"}
                    </p>
                    <div className="flex flex-wrap items-center gap-4">
                      {!a.withdrawnAt && (a.stage === "new" || a.stage === "shortlisted") ? (
                        <WithdrawButton id={a.id} title={a.job.title} />
                      ) : null}
                      {a.job.jobId ? (
                        <Button asChild variant="heroSecondary">
                          <Link href={`/app/opportunities/${a.job.jobId}`}>View job</Link>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

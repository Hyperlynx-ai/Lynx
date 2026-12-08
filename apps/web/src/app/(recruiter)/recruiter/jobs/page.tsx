import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { COUNTRIES } from "@lynx/shared/candidate"
import { POSTING_STATUSES, POSTING_TYPES } from "@lynx/shared/postings"
import { Badge } from "@lynx/ui/components/badge"
import { Button } from "@lynx/ui/components/button"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { EmptyState } from "@lynx/ui/components/states"

import { getJobs, type Posting } from "@/lib/recruiter/jobs"

export const metadata: Metadata = { title: "Jobs" }

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
})

const STATUS_TONE = { draft: "neutral", published: "accent", closed: "neutral" } as const

function where(job: Posting) {
  const country = job.country
    ? (COUNTRIES[job.country as keyof typeof COUNTRIES] ?? job.country)
    : null
  const place = [job.city, country].filter(Boolean).join(", ")
  if (job.remote) return place ? `Remote · ${place}` : "Remote"
  return place
}

/** The company's jobs: drafts, published and closed. */
export default async function RecruiterJobsPage() {
  const { data, status } = await getJobs()
  if (status === 404) redirect("/recruiter/onboarding")

  return (
    <div className="flex max-w-6xl flex-col gap-gap-md">
      <div className="flex flex-col gap-gap-sm md:flex-row md:items-end md:justify-between">
        <Headline
          as="h1"
          size="title"
          title="Jobs"
          lede="Published jobs appear in candidates' opportunities with the Affiliated tag."
        />
        <Button asChild className="self-start md:self-auto">
          <Link href="/recruiter/jobs/new">Post a job</Link>
        </Button>
      </div>

      {!data ? (
        <Notice tone="error" title="Couldn't load your jobs">
          The service didn&apos;t answer (HTTP {status}). Try again in a moment.
        </Notice>
      ) : (
        <>
          {!data.canPublish ? (
            <Notice title="Publishing opens after approval">
              Save drafts now; you can publish them once the Hyperlynx team approves your company.
            </Notice>
          ) : null}
          {data.jobs.length === 0 ? (
            <EmptyState
              title="No jobs yet."
              description="Post your first job: Lynx can draft the description from a few notes."
            />
          ) : (
            <div className="overflow-x-auto border border-border">
              <table className="w-full min-w-[640px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-border">
                    {["Job", "Status", "Applicants", "Where", "Last change"].map((h) => (
                      <th
                        key={h}
                        scope="col"
                        className="px-4 py-3 text-small font-normal text-text-secondary"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.jobs.map((job) => (
                    <tr
                      key={job.id}
                      className="border-b border-border-subtle transition-colors duration-200 ease-standard last:border-b-0 hover:bg-neutral-tint"
                    >
                      <td className="max-w-md px-4 py-3">
                        <Link
                          href={`/recruiter/jobs/${job.id}`}
                          className="text-label [overflow-wrap:anywhere] text-text-primary underline-offset-4 hover:underline"
                        >
                          {job.title}
                        </Link>
                        <p className="text-small text-text-secondary">
                          {POSTING_TYPES[job.employmentType as keyof typeof POSTING_TYPES]}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={STATUS_TONE[job.status]} dot={job.status === "published"}>
                          {POSTING_STATUSES[job.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-mono tabular">
                        {job.status === "draft" ? null : (
                          <Link
                            href={`/recruiter/jobs/${job.id}/applicants`}
                            aria-label={`${job.applicants} ${job.applicants === 1 ? "applicant" : "applicants"} for ${job.title}`}
                            className="text-text-primary underline-offset-4 hover:underline"
                          >
                            {job.applicants}
                          </Link>
                        )}
                      </td>
                      <td className="px-4 py-3 text-body text-text-secondary">{where(job)}</td>
                      <td className="px-4 py-3 font-mono text-mono text-text-secondary tabular">
                        {dateFormat.format(new Date(job.updatedAt))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}

import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { POSTING_STATUSES } from "@lynx/shared/postings"
import { Badge } from "@lynx/ui/components/badge"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"

import { JobForm } from "@/components/recruiter/job-form"
import { valuesFrom } from "@/components/recruiter/job-form-values"
import { getRecruiterMe } from "@/lib/recruiter/api"
import { getJob } from "@/lib/recruiter/jobs"

export const metadata: Metadata = { title: "Job" }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
})

export default async function JobPage({ params, searchParams }: Props) {
  const { id } = await params
  const justSaved = (await searchParams).saved
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const [{ data, status }, me] = await Promise.all([getJob(id), getRecruiterMe()])
  if (status === 404 && !me?.company) redirect("/recruiter/onboarding")
  if (status === 404) notFound()

  return (
    <div className="flex max-w-4xl flex-col gap-gap-lg">
      <div className="flex flex-col gap-2">
        <p className="text-small text-text-secondary">
          <Link href="/recruiter/jobs" className="hover:text-text-primary">
            Jobs
          </Link>{" "}
          / {data?.job.status === "draft" ? "Draft" : "Job"}
        </p>
        <Headline
          as="h1"
          size="title"
          title={data?.job.title ?? "Job"}
          lede={
            data?.job.status === "published"
              ? "Live in candidates' opportunities. Changes you save show at once."
              : data?.job.status === "closed"
                ? "Closed: candidates don't see it. Reopen it to take applications again."
                : "A draft: only your company sees it."
          }
        />
        {data ? (
          <p className="flex flex-wrap items-center gap-2 text-small text-text-secondary">
            <Badge
              tone={data.job.status === "published" ? "accent" : "neutral"}
              dot={data.job.status === "published"}
            >
              {POSTING_STATUSES[data.job.status]}
            </Badge>
            {data.job.publishedAt ? (
              <span>
                Published{" "}
                <span className="font-mono text-mono tabular">
                  {dateFormat.format(new Date(data.job.publishedAt))}
                </span>
              </span>
            ) : null}
            {data && data.job.status !== "draft" ? (
              <Link
                href={`/recruiter/jobs/${data.job.id}/applicants`}
                className="text-text-primary underline-offset-4 hover:underline"
              >
                See applicants
              </Link>
            ) : null}
            {data && data.canPublish ? (
              <Link
                href={`/recruiter/search?job=${data.job.id}`}
                className="text-text-primary underline-offset-4 hover:underline"
              >
                Find candidates for this job
              </Link>
            ) : null}
            {data ? (
              <Link
                href={`/recruiter/jobs/${data.job.id}/preview`}
                className="text-text-primary underline-offset-4 hover:underline"
              >
                See it as candidates do
              </Link>
            ) : null}
          </p>
        ) : null}
      </div>
      {!data || !me?.company ? (
        <Notice tone="error" title="Couldn't load the job">
          The service didn&apos;t answer (HTTP {status}). Try again in a moment.
        </Notice>
      ) : (
        <>
          {justSaved === "draft" ? <Notice tone="success">Draft saved.</Notice> : null}
          {justSaved === "published" ? (
            <Notice tone="success">Published. Candidates see it in their opportunities now.</Notice>
          ) : null}
          <JobForm
            job={data.job}
            initial={valuesFrom(data.job)}
            canPublish={data.canPublish}
            companyName={me.company.name}
          />
        </>
      )}
    </div>
  )
}

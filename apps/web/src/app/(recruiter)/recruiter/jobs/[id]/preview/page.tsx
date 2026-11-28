import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { COUNTRIES } from "@lynx/shared/candidate"
import { POSTING_TYPES } from "@lynx/shared/postings"
import { Badge } from "@lynx/ui/components/badge"
import { Notice } from "@lynx/ui/components/notice"

import { ApplyingFacts, JobView } from "@/components/jobs/job-view"
import { requireCompany } from "@/lib/recruiter/api"
import { getJob } from "@/lib/recruiter/jobs"

export const metadata: Metadata = { title: "Job preview" }

type Props = { params: Promise<{ id: string }> }

/** The job as candidates see it, for its recruiters. */
export default async function JobPreviewPage({ params }: Props) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const [{ data, status }, me] = await Promise.all([getJob(id), requireCompany()])
  if (status === 404) notFound()
  const company = me?.company
  if (!data || !company) {
    return (
      <Notice tone="error" title="Couldn't load the job">
        The service didn&apos;t answer (HTTP {status}). Try again in a moment.
      </Notice>
    )
  }
  const { job } = data
  const country = job.country
    ? (COUNTRIES[job.country as keyof typeof COUNTRIES] ?? job.country)
    : null
  const where = [job.city, country].filter(Boolean).join(", ")

  return (
    <JobView
      breadcrumb={
        <>
          <Link href="/recruiter/jobs" className="hover:text-text-primary">
            Jobs
          </Link>{" "}
          /{" "}
          <Link href={`/recruiter/jobs/${job.id}`} className="hover:text-text-primary">
            Edit
          </Link>{" "}
          / Preview
        </>
      }
      title={job.title}
      company={company.name}
      place={job.remote ? (where ? `Remote · ${where}` : "Remote") : where}
      badges={company.isAffiliated ? <Badge tone="accent">Affiliated</Badge> : null}
      chips={[
        POSTING_TYPES[job.employmentType as keyof typeof POSTING_TYPES],
        job.salaryText,
      ].filter((chip): chip is string => Boolean(chip))}
      description={job.description}
      about={{
        name: company.name,
        logoUrl: company.logoUrl,
        about: company.about,
        website: company.website,
      }}
      applying={
        <>
          <h2 className="text-heading text-text-primary">Apply on Hyperlynx</h2>
          <p className="text-body text-text-secondary">
            Candidates apply here with their profile and CV.
          </p>
          <ApplyingFacts
            questions={job.screeningQuestions}
            requireInterview={job.requireInterview}
          />
        </>
      }
    />
  )
}

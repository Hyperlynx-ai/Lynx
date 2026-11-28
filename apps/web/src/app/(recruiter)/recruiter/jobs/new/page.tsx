import type { Metadata } from "next"
import Link from "next/link"

import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"

import { JobForm } from "@/components/recruiter/job-form"
import { EMPTY_JOB } from "@/components/recruiter/job-form-values"
import { requireCompany } from "@/lib/recruiter/api"

export const metadata: Metadata = { title: "Post a job" }

export default async function NewJobPage() {
  const me = await requireCompany()

  return (
    <div className="flex max-w-4xl flex-col gap-gap-lg">
      <div className="flex flex-col gap-2">
        <p className="text-small text-text-secondary">
          <Link href="/recruiter/jobs" className="hover:text-text-primary">
            Jobs
          </Link>{" "}
          / New
        </p>
        <Headline
          as="h1"
          size="title"
          title="Post a job"
          lede="Describe the role. Save it as a draft, or publish it to candidates' opportunities."
        />
      </div>
      {!me?.company ? (
        <Notice tone="error" title="Couldn't load your company">
          The service didn&apos;t answer. Try again in a moment.
        </Notice>
      ) : (
        <JobForm
          job={null}
          initial={{ ...EMPTY_JOB, country: me.company.country ?? "" }}
          canPublish={me.company.status === "approved"}
          companyName={me.company.name}
        />
      )}
    </div>
  )
}

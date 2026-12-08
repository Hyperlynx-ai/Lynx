import { ArrowUpRight } from "lucide-react"

import { INTERVIEW_MINUTES } from "@lynx/shared/interviews"

import { Badge } from "@lynx/ui/components/badge"
import { Card } from "@lynx/ui/components/card"
import { Headline } from "@lynx/ui/components/headline"

import { CompanyLogo } from "@/components/recruiter/company-logo"

import { JobDescription } from "./job-description"

export type JobViewCompany = {
  name: string
  logoUrl: string | null
  about: string | null
  website: string
}

/**
 * A job's own page (candidate job page and the recruiter's preview): title,
 * company and place, status badges and facts, Lynx's reason, the
 * description, and a side column with how to apply and the company.
 */
export function JobView(props: {
  breadcrumb: React.ReactNode
  title: string
  company: string | null
  place: string | null
  badges?: React.ReactNode
  chips: string[]
  reason?: string | null
  description: string | null
  /** Shown when there is no description (external jobs). */
  noDescription?: React.ReactNode
  applying: React.ReactNode
  /** Practising for this job with Lynx (5.7). */
  practice?: React.ReactNode
  about?: JobViewCompany | null
  actions?: React.ReactNode
}) {
  const lede = [props.company, props.place].filter(Boolean).join(" · ")
  return (
    <div className="flex max-w-6xl flex-col gap-gap-lg">
      <div className="flex flex-col gap-gap-sm">
        <p className="text-small text-text-secondary">{props.breadcrumb}</p>
        <div className="flex items-start justify-between gap-gap-sm">
          <Headline
            as="h1"
            size="title"
            title={props.title}
            lede={lede || undefined}
            className="min-w-0 [overflow-wrap:anywhere]"
          />
          {props.actions}
        </div>
        {props.badges || props.chips.length ? (
          <ul className="flex flex-wrap gap-2" aria-label="Details">
            {props.badges ? <li className="contents">{props.badges}</li> : null}
            {props.chips.map((chip) => (
              <li key={chip}>
                <Badge>{chip}</Badge>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="grid gap-gap-lg lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-gap-md">
          {props.reason ? (
            <p className="max-w-[70ch] bg-neutral-tint p-3 text-body text-text-secondary">
              <span className="font-medium text-text-primary">Lynx: </span>
              {props.reason}
            </p>
          ) : null}
          {props.description?.trim() ? (
            <section aria-labelledby="about-the-job" className="flex flex-col gap-gap-sm">
              <h2 id="about-the-job" className="text-heading text-text-primary">
                About the job
              </h2>
              <JobDescription text={props.description} />
            </section>
          ) : (
            (props.noDescription ?? null)
          )}
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-24">
          <Card className="gap-gap-sm">{props.applying}</Card>
          {props.practice ? <Card className="gap-gap-sm">{props.practice}</Card> : null}
          {props.about ? (
            <Card className="gap-gap-sm">
              <div className="flex items-center gap-gap-sm">
                <CompanyLogo name={props.about.name} logoUrl={props.about.logoUrl} size="sm" />
                <h2 className="min-w-0 text-heading [overflow-wrap:anywhere] text-text-primary">
                  {props.about.name}
                </h2>
              </div>
              {props.about.about ? (
                <p className="text-body text-text-secondary">{props.about.about}</p>
              ) : null}
              <a
                href={props.about.website}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 self-start border-b border-border py-1 text-label text-text-primary transition-colors duration-200 ease-standard hover:border-accent"
              >
                Visit the website
                <ArrowUpRight aria-hidden="true" className="size-4" />
              </a>
            </Card>
          ) : null}
        </aside>
      </div>
    </div>
  )
}

/** The screening questions and interview note, as candidates see them before applying. */
export function ApplyingFacts({
  questions,
  requireInterview,
}: {
  questions: string[]
  requireInterview: boolean
}) {
  if (!questions.length && !requireInterview) return null
  return (
    <div className="flex flex-col gap-2 text-body text-text-secondary">
      {questions.length ? (
        <>
          <p>When you apply, you&apos;ll answer:</p>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-text-primary marker:text-text-secondary">
            {questions.map((q) => (
              <li key={q} className="[overflow-wrap:anywhere]">
                {q}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {requireInterview ? (
        <p>
          This job asks for a {INTERVIEW_MINUTES}-minute Lynx interview before you apply. It&apos;s
          recorded and proctored, and you get one try. The company sees your scores and integrity
          summary with your application.
        </p>
      ) : null}
    </div>
  )
}

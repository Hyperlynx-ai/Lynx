import type { Metadata } from "next"
import Link from "next/link"

import { COUNTRIES } from "@lynx/shared/candidate"
import { COMPANY_STATUSES, CompanyStatus } from "@lynx/shared/recruiter"
import type { paths } from "@lynx/types/api"
import { Badge } from "@lynx/ui/components/badge"
import { Card } from "@lynx/ui/components/card"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { EmptyState } from "@lynx/ui/components/states"
import { cn } from "@lynx/ui/lib/utils"

import { ReviewControls } from "@/components/admin/review-controls"
import { CompanyLogo } from "@/components/recruiter/company-logo"
import { apiFetchAsUser } from "@/lib/api/server"

export const metadata: Metadata = { title: "Admin · Recruiters" }

type QueueResponse =
  paths["/admin/recruiters"]["get"]["responses"]["200"]["content"]["application/json"]

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
})
const PROVIDERS: Record<string, string> = { google: "Google", email: "email and password" }

export default async function AdminRecruitersPage({ searchParams }: Props) {
  const params = await searchParams
  const status = CompanyStatus.catch("pending").parse(params.status)
  const res = await apiFetchAsUser(`/admin/recruiters?status=${status}`)
  const data = res.ok ? ((await res.json()) as QueueResponse) : null

  return (
    <div className="flex flex-col gap-gap-md">
      <Headline
        as="h1"
        size="title"
        title="Recruiter approvals"
        lede="Check each company before its recruiters can publish jobs. Approval makes the company affiliated."
      />
      <nav aria-label="Status" className="flex gap-6 overflow-x-auto border-b border-border">
        {CompanyStatus.options.map((s) => (
          <Link
            key={s}
            href={s === "pending" ? "/admin/recruiters" : `/admin/recruiters?status=${s}`}
            aria-current={s === status ? "page" : undefined}
            className={cn(
              "-mb-px shrink-0 border-b py-3 text-label transition-colors duration-200 ease-standard",
              s === status
                ? "border-text-primary text-text-primary"
                : "border-transparent text-text-secondary hover:text-text-primary"
            )}
          >
            {COMPANY_STATUSES[s]}
            {data ? (
              <span className="ml-2 font-mono text-mono tabular">{data.counts[s]}</span>
            ) : null}
          </Link>
        ))}
      </nav>

      {!data ? (
        <Notice tone="error" title="Couldn't load the queue">
          The API didn&apos;t answer (HTTP {res.status}). Try again in a moment.
        </Notice>
      ) : data.companies.length === 0 ? (
        <EmptyState
          title={
            status === "pending"
              ? "Nothing to review."
              : `No ${COMPANY_STATUSES[status].toLowerCase()} companies.`
          }
          description={
            status === "pending" ? "New companies appear here when recruiters sign up." : undefined
          }
        />
      ) : (
        <ul className="flex flex-col gap-4">
          {data.companies.map((c) => {
            const country = c.country
              ? (COUNTRIES[c.country as keyof typeof COUNTRIES] ?? c.country)
              : null
            return (
              <li key={c.id}>
                <Card>
                  <div className="flex items-start gap-gap-sm">
                    <CompanyLogo name={c.name} logoUrl={c.logoUrl} />
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <h2 className="text-heading [overflow-wrap:anywhere] text-text-primary">
                        {c.name}
                      </h2>
                      <p className="flex flex-wrap gap-2">
                        {c.domainMatches ? (
                          <Badge tone="accent">Domain matches</Badge>
                        ) : (
                          <Badge tone="warning" dot>
                            Domain differs
                          </Badge>
                        )}
                        {c.isAffiliated ? <Badge tone="accent">Affiliated</Badge> : null}
                      </p>
                    </div>
                  </div>
                  <dl className="grid gap-x-gap-md gap-y-2 text-body md:grid-cols-[10rem_minmax(0,1fr)]">
                    <dt className="text-text-secondary">Website</dt>
                    <dd className="min-w-0 [overflow-wrap:anywhere]">
                      <a
                        href={c.website}
                        target="_blank"
                        rel="noreferrer"
                        className="text-text-primary underline-offset-4 hover:underline"
                      >
                        {c.website}
                      </a>
                    </dd>
                    <dt className="text-text-secondary">Work email domain</dt>
                    <dd className="min-w-0 [overflow-wrap:anywhere] text-text-primary">
                      @{c.emailDomain}
                    </dd>
                    <dt className="text-text-secondary">Created by</dt>
                    <dd className="min-w-0 [overflow-wrap:anywhere] text-text-primary">
                      {c.createdBy
                        ? [
                            c.createdBy.name,
                            c.createdBy.email,
                            c.createdBy.provider
                              ? `signed up with ${PROVIDERS[c.createdBy.provider] ?? c.createdBy.provider}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        : "Account deleted"}
                    </dd>
                    <dt className="text-text-secondary">Recruiters</dt>
                    <dd className="font-mono text-mono text-text-primary tabular">{c.members}</dd>
                    {country ? (
                      <>
                        <dt className="text-text-secondary">Headquarters</dt>
                        <dd className="text-text-primary">{country}</dd>
                      </>
                    ) : null}
                    <dt className="text-text-secondary">Created</dt>
                    <dd className="font-mono text-mono text-text-primary tabular">
                      {dateFormat.format(new Date(c.createdAt))}
                    </dd>
                    {c.about ? (
                      <>
                        <dt className="text-text-secondary">About</dt>
                        <dd className="text-text-primary">{c.about}</dd>
                      </>
                    ) : null}
                    {c.reviewNote ? (
                      <>
                        <dt className="text-text-secondary">Rejection note</dt>
                        <dd className="text-text-primary">{c.reviewNote}</dd>
                      </>
                    ) : null}
                  </dl>
                  <ReviewControls id={c.id} name={c.name} status={c.status} />
                </Card>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

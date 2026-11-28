import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { APPLICATION_STAGES, ApplicationStage, STAGE_TONES } from "@lynx/shared/applications"
import { EXPERIENCE_LEVELS } from "@lynx/shared/candidate"
import { Badge } from "@lynx/ui/components/badge"
import { Card } from "@lynx/ui/components/card"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { EmptyState } from "@lynx/ui/components/states"
import { cn } from "@lynx/ui/lib/utils"

import { ApplicantDetails } from "@/components/applications/applicant-details"
import { Drawer } from "@/components/applications/drawer"
import { postedAgo } from "@/components/opportunities/opportunity-card"
import { type Applicant, getApplicant, getPipeline } from "@/lib/applications/api"

export const metadata: Metadata = { title: "Applicants" }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const UUID = /^[0-9a-f-]{36}$/i
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
})

/** One line about an applicant: roles, experience, where they live. */
function summary(a: Applicant) {
  const level = a.candidate.experienceLevel
    ? EXPERIENCE_LEVELS[a.candidate.experienceLevel as keyof typeof EXPERIENCE_LEVELS]
    : null
  return [a.candidate.targetRoles.slice(0, 2).join(", "), level, a.candidate.location]
    .filter(Boolean)
    .join(" · ")
}

function StageBadge({ a }: { a: Applicant }) {
  return a.withdrawnAt ? (
    <Badge className="shrink-0">Withdrawn</Badge>
  ) : (
    <Badge tone={STAGE_TONES[a.stage]} dot className="shrink-0">
      {APPLICATION_STAGES[a.stage]}
    </Badge>
  )
}

/**
 * A job's applicants (roadmap 4.3): stage columns or a table, and a drawer
 * with everything about one applicant. Only approved companies see it.
 */
export default async function ApplicantsPage({ params, searchParams }: Props) {
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const query = await searchParams
  const view = query.view === "table" ? "table" : "board"
  const selected =
    typeof query.applicant === "string" && UUID.test(query.applicant) ? query.applicant : null

  const [{ data, status }, details] = await Promise.all([
    getPipeline(id),
    selected ? getApplicant(selected) : Promise.resolve(null),
  ])
  if (status === 404) notFound()

  const base = `/recruiter/jobs/${id}/applicants`
  const href = (change: { view?: string; applicant?: string | null }) => {
    const next = new URLSearchParams()
    const v = change.view ?? view
    if (v === "table") next.set("view", "table")
    const applicant = change.applicant === undefined ? selected : change.applicant
    if (applicant) next.set("applicant", applicant)
    const q = next.toString()
    return q ? `${base}?${q}` : base
  }

  const breadcrumb = (
    <p className="text-small text-text-secondary">
      <Link href="/recruiter/jobs" className="hover:text-text-primary">
        Jobs
      </Link>{" "}
      /{" "}
      <Link href={`/recruiter/jobs/${id}`} className="hover:text-text-primary">
        {data ? "Edit" : "Job"}
      </Link>{" "}
      / Applicants
    </p>
  )

  if (!data) {
    return (
      <div className="flex max-w-4xl flex-col gap-gap-lg">
        {breadcrumb}
        <Headline as="h1" size="title" title="Applicants" />
        {status === 403 ? (
          <Notice title="Applicants show after approval">
            Once the Hyperlynx team approves your company, its jobs can be published and you see who
            applies here.
          </Notice>
        ) : (
          <Notice tone="error" title="Couldn't load the applicants">
            The service didn&apos;t answer (HTTP {status}). Try again in a moment.
          </Notice>
        )}
      </div>
    )
  }

  const apps = data.applications
  const active = apps.filter((a) => !a.withdrawnAt).length
  const plural = (n: number) =>
    new Intl.PluralRules("en-GB").select(n) === "one" ? "1 applicant" : `${n} applicants`

  return (
    <div className="flex flex-col gap-gap-md">
      <div className="flex flex-col gap-2">
        {breadcrumb}
        <Headline
          as="h1"
          size="title"
          title={data.job.title}
          lede={
            apps.length
              ? `${plural(active)}${apps.length > active ? `, and ${apps.length - active} withdrawn` : ""}. Open one to see their profile, CV and answers.`
              : "Nobody has applied yet."
          }
          className="[overflow-wrap:anywhere]"
        />
      </div>

      {apps.length === 0 ? (
        <EmptyState
          title="No applicants yet."
          description={
            data.job.status === "published"
              ? "Candidates whose profile fits see this job in their opportunities. New applicants show here, and in your notifications."
              : "Publish the job to take applications."
          }
        />
      ) : (
        <>
          <nav aria-label="Views" className="flex gap-6 border-b border-border">
            {(["board", "table"] as const).map((v) => (
              <Link
                key={v}
                href={href({ view: v, applicant: null })}
                aria-current={view === v ? "page" : undefined}
                className={cn(
                  "-mb-px border-b py-3 text-label transition-colors duration-200 ease-standard",
                  view === v
                    ? "border-text-primary text-text-primary"
                    : "border-transparent text-text-secondary hover:text-text-primary"
                )}
              >
                {v === "board" ? "Stages" : "Table"}
              </Link>
            ))}
          </nav>

          {view === "board" ? (
            <div className="grid gap-gap-md md:grid-cols-2 xl:grid-cols-4">
              {ApplicationStage.options.map((stage) => {
                const column = apps.filter((a) => a.stage === stage)
                return (
                  <section
                    key={stage}
                    aria-labelledby={`stage-${stage}`}
                    className="flex flex-col gap-gap-sm"
                  >
                    <h2
                      id={`stage-${stage}`}
                      className="flex items-center justify-between border-b border-border pb-2 text-label text-text-primary"
                    >
                      {APPLICATION_STAGES[stage]}
                      <span className="font-mono text-mono text-text-secondary tabular">
                        {column.length}
                      </span>
                    </h2>
                    {column.length === 0 ? (
                      <p className="text-small text-text-secondary">Nobody here.</p>
                    ) : (
                      <ul className="flex flex-col gap-2">
                        {column.map((a) => (
                          <li key={a.id}>
                            <Card
                              interactive
                              className={cn(
                                "relative gap-2 p-4 md:p-4",
                                a.id === selected && "border-border-strong"
                              )}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <h3 className="min-w-0 text-label [overflow-wrap:anywhere] text-text-primary">
                                  {/* The link covers the whole card. */}
                                  <Link
                                    href={href({ applicant: a.id })}
                                    scroll={false}
                                    className="outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent"
                                  >
                                    {a.candidate.name ?? "Candidate"}
                                  </Link>
                                </h3>
                                {a.withdrawnAt ? (
                                  <Badge className="shrink-0">Withdrawn</Badge>
                                ) : null}
                              </div>
                              <p className="line-clamp-2 text-small text-text-secondary">
                                {summary(a)}
                              </p>
                              <p className="text-small text-text-secondary">
                                Applied {postedAgo(a.createdAt)}
                              </p>
                            </Card>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                )
              })}
            </div>
          ) : (
            <div className="overflow-x-auto border border-border">
              <table className="w-full min-w-[640px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-border">
                    {["Applicant", "Stage", "Lives in", "Applied"].map((h) => (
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
                  {apps.map((a) => (
                    <tr
                      key={a.id}
                      className={cn(
                        "border-b border-border-subtle transition-colors duration-200 ease-standard last:border-b-0 hover:bg-neutral-tint",
                        a.id === selected && "bg-accent-tint"
                      )}
                    >
                      <td className="max-w-xs px-4 py-3">
                        <Link
                          href={href({ applicant: a.id })}
                          scroll={false}
                          className="text-label [overflow-wrap:anywhere] text-text-primary underline-offset-4 hover:underline"
                        >
                          {a.candidate.name ?? "Candidate"}
                        </Link>
                        <p className="text-small text-text-secondary">
                          {a.candidate.targetRoles.slice(0, 2).join(", ")}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <StageBadge a={a} />
                      </td>
                      <td className="px-4 py-3 text-body text-text-secondary">
                        {a.candidate.location}
                      </td>
                      <td className="px-4 py-3 font-mono text-mono text-text-secondary tabular">
                        {dateFormat.format(new Date(a.createdAt))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {selected ? (
        <Drawer
          key={selected}
          title={details?.data?.application.candidate.name ?? "Applicant"}
          closeHref={href({ applicant: null })}
        >
          {details?.data ? (
            <ApplicantDetails a={details.data.application} />
          ) : (
            <Notice tone="error" title="Couldn't load this applicant">
              {details?.status === 404
                ? "This application isn't in your company's jobs."
                : "The service didn't answer. Try again in a moment."}
            </Notice>
          )}
        </Drawer>
      ) : null}
    </div>
  )
}

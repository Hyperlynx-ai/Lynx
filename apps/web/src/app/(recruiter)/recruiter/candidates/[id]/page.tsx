import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { APPLICATION_STAGES, STAGE_TONES } from "@lynx/shared/applications"
import {
  COUNTRIES,
  EDUCATION_LEVELS,
  EXPERIENCE_LEVELS,
  PATHWAYS,
  VISA_STATUSES,
} from "@lynx/shared/candidate"
import { CvData } from "@lynx/shared/cv"
import { Badge } from "@lynx/ui/components/badge"
import { Card } from "@lynx/ui/components/card"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"

import {
  ContactFacts,
  Facts,
  Section,
  VerificationInterview,
} from "@/components/applications/applicant-details"
import { CvDownload } from "@/components/applications/cv-download"
import { CvView } from "@/components/cv/cv-view"
import { yearsText } from "@/components/recruiter/candidate-card"
import { InviteToApply } from "@/components/recruiter/invite-to-apply"
import { ProfileShortlists } from "@/components/recruiter/profile-shortlists"
import { getRecruiterMe } from "@/lib/recruiter/api"
import { getProfile, type ViewQuota } from "@/lib/recruiter/profiles"

export const metadata: Metadata = { title: "Candidate" }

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
const timeFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
})

const label = <T extends Record<string, string>>(map: T, key: string | null) =>
  key ? (map[key as keyof T] ?? key) : null

function Crumbs() {
  return (
    <p className="text-small text-text-secondary">
      <Link href="/recruiter/search" className="hover:text-text-primary">
        Candidates
      </Link>{" "}
      / Profile
    </p>
  )
}

/** "12 of 50 profiles opened in the last 24 hours". */
function quotaText(quota: ViewQuota) {
  return (
    <>
      <span className="font-mono text-mono text-text-primary tabular">{quota.used}</span> of{" "}
      <span className="font-mono text-mono tabular">{quota.limit}</span> profile views used in the
      last 24 hours
    </>
  )
}

/**
 * A candidate's full profile for a recruiter (6.3, ADR 0014): the full name,
 * profile, skills, Lynx's verification interview, the CV Lynx read, what they
 * have to do with the company, and the side column with contact details (when
 * shared or after applying), "Invite to apply" and the shortlists. Opening it
 * is logged and may use one of the day's 50 views.
 */
export default async function CandidateProfilePage({ params, searchParams }: Props) {
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const search = (await searchParams).search
  const searchId = typeof search === "string" && UUID.test(search) ? search : undefined

  const { profile: p, quota, status } = await getProfile(id, searchId)

  if (status === 404) {
    const me = await getRecruiterMe()
    if (me && !me.company) redirect("/recruiter/onboarding")
    notFound()
  }

  if (!p) {
    return (
      <div className="flex max-w-3xl flex-col gap-gap-md">
        <div className="flex flex-col gap-2">
          <Crumbs />
          <Headline as="h1" size="title" title="Candidate profile" />
        </div>
        {status === 429 && quota ? (
          <Notice title={`You've opened ${quota.limit} profiles in the last 24 hours`}>
            {quota.nextFreeAt ? (
              <>
                The next view frees up at{" "}
                <span className="font-mono text-mono tabular">
                  {timeFormat.format(new Date(quota.nextFreeAt))}
                </span>
                .{" "}
              </>
            ) : null}
            Profiles you opened in the last 24 hours, and people who applied to your jobs, still
            open. You can add anyone to a shortlist from the search results.
          </Notice>
        ) : status === 403 ? (
          <Notice title="Profiles open once your company is approved">
            The Hyperlynx team checks every company before it can see candidates.
          </Notice>
        ) : (
          <Notice tone="error" title="Couldn't open this profile">
            The service didn&apos;t answer. Try again in a moment.
          </Notice>
        )}
      </div>
    )
  }

  const name = p.name ?? "This candidate"
  const first = p.name?.split(/\s+/)[0] ?? "They"
  const cv = p.cv ? CvData.safeParse(p.cv.data) : null
  const lede = [p.headline ?? (p.targetRoles.length ? p.targetRoles.join(", ") : null), p.location]
    .filter(Boolean)
    .join(" · ")
  const experience =
    p.yearsExperience !== null
      ? `${yearsText(p.yearsExperience)} (from the CV)`
      : label(EXPERIENCE_LEVELS, p.experienceLevel)
  const excluded = [
    ...p.invites.map((i) => i.postingId),
    ...p.applications.filter((a) => !a.withdrawn).map((a) => a.postingId),
  ]

  return (
    <div className="flex flex-col gap-gap-md">
      <div className="flex flex-col gap-2">
        <Crumbs />
        <Headline as="h1" size="title" title={name} lede={lede || undefined} />
        <div className="flex flex-wrap items-center gap-2">
          {p.interview?.verifiedUntil ? (
            <Badge tone="accent" dot>
              Lynx Verified
            </Badge>
          ) : null}
          {p.interview ? (
            <Badge>
              Interview score{" "}
              <span className="ml-1 font-mono text-mono tabular">{p.interview.score}</span>
            </Badge>
          ) : null}
          {p.view.applicant ? <Badge>Applied to your jobs</Badge> : null}
        </div>
        <p className="text-small text-text-secondary">
          {p.view.applicant
            ? "Applied to your company's jobs, so opening this profile uses no view. "
            : !p.view.counted
              ? "Opened in the last 24 hours, so this uses no view. "
              : null}
          {quotaText(p.quota)}.
        </p>
      </div>

      <div className="grid items-start gap-gap-md lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-gap-lg">
        <div className="flex min-w-0 flex-col gap-gap-md">
          <Section title="Profile">
            <Facts
              rows={[
                ["Lives in", p.location],
                ["Looking for", p.targetRoles.join(", ")],
                ["Experience", experience],
                ["Education", label(EDUCATION_LEVELS, p.educationLevel)],
                ["Wants to work in", p.countries.map((c) => label(COUNTRIES, c)).join(", ")],
                ["Work authorization", label(VISA_STATUSES, p.visaStatus)],
                ["Next step", p.pathways.map((x) => label(PATHWAYS, x)).join(", ")],
                ["Languages", p.languages.join(", ")],
              ]}
            />
          </Section>

          {p.skills.length ? (
            <Section title="Skills">
              <ul className="flex flex-wrap gap-2" aria-label="Skills">
                {p.skills.map((skill) => (
                  <li key={skill} className="max-w-full">
                    <Badge className="max-w-full truncate">{skill}</Badge>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          {p.interview ? <VerificationInterview i={p.interview} /> : null}

          <Section title="CV">
            {!p.cv || !cv?.success ? (
              <p className="text-body text-text-secondary">This CV can&apos;t be shown.</p>
            ) : (
              <div className="flex flex-col gap-gap-sm">
                <p className="text-body text-text-secondary">
                  The CV Lynx read for search: {p.cv.label ?? p.cv.fileName ?? "CV"}, version{" "}
                  <span className="font-mono text-mono tabular">{p.cv.version}</span>
                </p>
                <CvDownload cv={cv.data} />
                <details className="group">
                  <summary className="cursor-pointer text-label text-text-primary">
                    Read the CV here
                  </summary>
                  <div className="mt-gap-sm">
                    <CvView cv={cv.data} />
                  </div>
                </details>
              </div>
            )}
          </Section>

          {p.applications.length || p.invites.length ? (
            <Section title="With your company">
              <ul className="flex flex-col">
                {p.applications.map((a) => (
                  <li
                    key={a.id}
                    className="flex flex-wrap items-center justify-between gap-x-gap-sm gap-y-2 border-b border-border-subtle py-2 last:border-b-0"
                  >
                    <span className="flex min-w-0 flex-wrap items-center gap-2 text-body">
                      <Link
                        href={`/recruiter/jobs/${a.postingId}/applicants?applicant=${a.id}`}
                        className="[overflow-wrap:anywhere] text-text-primary underline-offset-4 hover:underline"
                      >
                        Applied for {a.jobTitle}
                      </Link>
                      {a.withdrawn ? (
                        <Badge>Withdrawn</Badge>
                      ) : (
                        <Badge tone={STAGE_TONES[a.stage]} dot>
                          {APPLICATION_STAGES[a.stage]}
                        </Badge>
                      )}
                    </span>
                    <span className="font-mono text-mono text-text-secondary tabular">
                      {dateFormat.format(new Date(a.createdAt))}
                    </span>
                  </li>
                ))}
                {p.invites.map((i) => (
                  <li
                    key={i.postingId}
                    className="flex flex-wrap items-center justify-between gap-x-gap-sm gap-y-2 border-b border-border-subtle py-2 last:border-b-0"
                  >
                    <span className="min-w-0 text-body [overflow-wrap:anywhere] text-text-primary">
                      Invited to apply for {i.jobTitle}
                    </span>
                    <span className="font-mono text-mono text-text-secondary tabular">
                      {dateFormat.format(new Date(i.createdAt))}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
        </div>

        <aside className="flex min-w-0 flex-col gap-gap-md lg:sticky lg:top-24">
          <Card>
            <h2 className="text-heading text-text-primary">Contact</h2>
            {p.contact && (p.contact.email || p.contact.phone) ? (
              <ContactFacts contact={p.contact} />
            ) : (
              <p className="text-body text-text-secondary">
                {first} keeps their contact details private. Invite them to apply: if they do, you
                see their details with the application.
              </p>
            )}
          </Card>

          <Card>
            <h2 className="text-heading text-text-primary">Invite to apply</h2>
            <p className="text-body text-text-secondary">
              {first} gets a notification with a link to the job. One invitation per job.
            </p>
            <InviteToApply
              candidateId={p.candidateId}
              name={first}
              jobs={p.jobs}
              excluded={excluded}
            />
          </Card>

          <Card>
            <div className="flex flex-wrap items-baseline justify-between gap-x-gap-sm">
              <h2 className="text-heading text-text-primary">Shortlists</h2>
              <Link
                href="/recruiter/shortlists"
                className="text-small text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
              >
                See all
              </Link>
            </div>
            <ProfileShortlists candidateId={p.candidateId} name={first} shortlists={p.shortlists} />
          </Card>
        </aside>
      </div>
    </div>
  )
}

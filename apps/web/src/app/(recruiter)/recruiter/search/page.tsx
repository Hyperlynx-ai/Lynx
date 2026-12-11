import type { Metadata } from "next"
import Link from "next/link"

import { COUNTRIES, EXPERIENCE_LEVELS } from "@lynx/shared/candidate"
import { SEARCH_QUERY_MAX, SearchInput } from "@lynx/shared/search"
import { Button } from "@lynx/ui/components/button"
import { Headline } from "@lynx/ui/components/headline"
import { Input } from "@lynx/ui/components/input"
import { Notice } from "@lynx/ui/components/notice"
import { Select } from "@lynx/ui/components/select"
import { EmptyState } from "@lynx/ui/components/states"

import { CandidateCard } from "@/components/recruiter/candidate-card"
import { RerankRunner } from "@/components/recruiter/rerank-runner"
import { ShortlistMenu } from "@/components/recruiter/shortlist-menu"
import { requireCompany } from "@/lib/recruiter/api"
import { getJob } from "@/lib/recruiter/jobs"
import { getShortlists, getViewQuota } from "@/lib/recruiter/profiles"
import { runSearch, type SearchView } from "@/lib/recruiter/search"

export const metadata: Metadata = { title: "Candidates" }

type Params = {
  q?: string
  country?: string
  level?: string
  years?: string
  skills?: string
  verified?: string
  job?: string
}

const YEARS = ["1", "2", "3", "5", "10"] as const
const EXAMPLES = [
  "React developer in Dubai, 3+ years",
  "ICU nurse in Riyadh, verified",
  "Accountant with ACCA and IFRS",
]

/** Only the values we know, so links and the API get clean input. */
function clean(params: Params): Record<string, string> {
  const out: Record<string, string> = {}
  const q = params.q?.trim().slice(0, SEARCH_QUERY_MAX)
  if (q) out.q = q
  if (params.country && params.country in COUNTRIES) out.country = params.country
  if (params.level && params.level in EXPERIENCE_LEVELS) out.level = params.level
  if (params.years && (YEARS as readonly string[]).includes(params.years)) out.years = params.years
  const skills = skillList(params.skills)
  if (skills.length) out.skills = skills.join(", ")
  if (params.verified === "1") out.verified = "1"
  if (params.job && /^[0-9a-f-]{36}$/i.test(params.job)) out.job = params.job
  return out
}

function skillList(value: string | undefined) {
  return [
    ...new Set(
      (value ?? "")
        .split(",")
        .map((s) => s.trim().slice(0, 60))
        .filter(Boolean)
    ),
  ].slice(0, 10)
}

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`

/** What Lynx took from the words, as a line: "React developer · United Arab Emirates · 3+ years". */
function understoodLine(search: SearchView) {
  const u = search.understood
  if (!u) return null
  const parts = [
    u.text ? `“${u.text}”` : null,
    u.countries.length
      ? u.countries.map((c) => COUNTRIES[c as keyof typeof COUNTRIES] ?? c).join(", ")
      : null,
    u.minYears ? `${u.minYears}+ years` : null,
    u.verifiedOnly ? "Lynx Verified only" : null,
  ].filter(Boolean)
  // Worth a line only when Lynx turned words into filters.
  return u.countries.length || u.minYears || u.verifiedOnly ? parts.join(" · ") : null
}

export default async function CandidateSearchPage({
  searchParams,
}: {
  searchParams: Promise<Params>
}) {
  const me = await requireCompany()
  const params = clean(await searchParams)

  // "Find candidates for this job": the job's title and country to start with.
  const job = params.job ? (await getJob(params.job)).data?.job : null
  if (job && !params.q) {
    params.q = job.title.slice(0, SEARCH_QUERY_MAX)
    if (!params.country && !job.remote && job.country && job.country in COUNTRIES) {
      params.country = job.country
    }
  }

  const asked = Boolean(
    params.q || params.country || params.level || params.years || params.skills || params.verified
  )
  const approved = me?.company?.status === "approved"
  const [result, lists, quota] = await Promise.all([
    asked && approved
      ? runSearch(
          SearchInput.parse({
            query: params.q ?? "",
            countries: params.country ? [params.country] : [],
            levels: params.level ? [params.level] : [],
            minYears: params.years ? Number(params.years) : null,
            skills: skillList(params.skills),
            verifiedOnly: params.verified === "1",
            postingId: job ? job.id : null,
          })
        )
      : null,
    asked && approved ? getShortlists() : null,
    asked && approved ? getViewQuota() : null,
  ])
  const shortlists = (lists?.shortlists ?? []).map(({ id, name }) => ({ id, name }))
  const search = result?.search ?? null
  const filtered = Boolean(
    params.country || params.level || params.years || params.skills || params.verified
  )
  const understood = search ? understoodLine(search) : null

  return (
    <div className="flex flex-col gap-gap-md">
      <div className="flex flex-col gap-2">
        {job ? (
          <p className="text-small text-text-secondary">
            <Link href={`/recruiter/jobs/${job.id}`} className="hover:text-text-primary">
              {job.title}
            </Link>{" "}
            / Candidates
          </p>
        ) : null}
        <Headline
          as="h1"
          size="title"
          title="Candidates"
          lede={
            job
              ? `People who might fit ${job.title}. Lynx reads the job and ranks the closest profiles.`
              : "Search people who chose to be visible to recruiters. Describe who you need in your own words; Lynx ranks the closest profiles."
          }
        />
      </div>

      {!me ? (
        <Notice tone="error" title="Couldn't load your company">
          The service didn&apos;t answer. Try again in a moment.
        </Notice>
      ) : !approved ? (
        <Notice title="Search opens once your company is approved">
          The Hyperlynx team checks every company before it can search candidates. Meanwhile you can
          draft jobs and complete your company page.
        </Notice>
      ) : (
        <>
          <form
            method="get"
            action="/recruiter/search"
            aria-label="Search candidates"
            className="flex flex-col gap-gap-sm"
          >
            {job ? <input type="hidden" name="job" value={job.id} /> : null}
            <label className="flex flex-col gap-2">
              <span className="text-label text-text-primary">Who are you looking for?</span>
              <Input
                name="q"
                defaultValue={params.q}
                placeholder="For example: data analyst with SQL in Amsterdam, 2+ years"
                maxLength={SEARCH_QUERY_MAX}
              />
            </label>
            <div className="grid gap-gap-sm md:grid-cols-2 md:items-end lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
              <label className="flex flex-col gap-2">
                <span className="text-label text-text-primary">Wants to work in</span>
                <Select name="country" defaultValue={params.country ?? ""}>
                  <option value="">Any country</option>
                  {Object.entries(COUNTRIES).map(([code, name]) => (
                    <option key={code} value={code}>
                      {name}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="flex flex-col gap-2">
                <span className="text-label text-text-primary">Experience level</span>
                <Select name="level" defaultValue={params.level ?? ""}>
                  <option value="">Any level</option>
                  {Object.entries(EXPERIENCE_LEVELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="flex flex-col gap-2">
                <span className="text-label text-text-primary">Years of experience</span>
                <Select name="years" defaultValue={params.years ?? ""}>
                  <option value="">Any</option>
                  {YEARS.map((y) => (
                    <option key={y} value={y}>
                      {y}+ years
                    </option>
                  ))}
                </Select>
              </label>
              <label className="flex flex-col gap-2">
                <span className="text-label text-text-primary">Skills</span>
                <Input
                  name="skills"
                  defaultValue={params.skills}
                  placeholder="SQL, Tableau"
                  maxLength={300}
                />
              </label>
              <div className="flex flex-wrap items-center gap-gap-md lg:h-11">
                <label className="flex items-center gap-2 text-body text-text-primary">
                  <input
                    type="checkbox"
                    name="verified"
                    value="1"
                    defaultChecked={params.verified === "1"}
                    className="size-4 accent-accent"
                  />
                  Lynx Verified
                </label>
                <Button type="submit" variant="heroSecondary">
                  Search
                </Button>
              </div>
            </div>
          </form>

          {!asked ? (
            <EmptyState
              title="Describe who you're looking for."
              description="Name the role, skills, place and years in plain words. You see each person's first name and initial, their profile and skills; never their age, gender or photo."
              action={
                <ul className="flex flex-wrap gap-x-gap-md gap-y-2" aria-label="Examples">
                  {EXAMPLES.map((example) => (
                    <li key={example}>
                      <Link
                        href={`/recruiter/search?${new URLSearchParams({ q: example })}`}
                        className="text-label text-text-primary underline-offset-4 hover:underline"
                      >
                        {example}
                      </Link>
                    </li>
                  ))}
                </ul>
              }
            />
          ) : !search ? (
            <Notice tone="error" title="Couldn't search just now">
              {result?.error === "job_not_found"
                ? "That job isn't one of your company's. Search without it."
                : "The service didn't answer. Try again in a moment."}
            </Notice>
          ) : (
            <>
              {search.understood?.ignored.length ? (
                <Notice title="Lynx left some words out">
                  {search.understood.ignored.map((w) => `“${w}”`).join(", ")}: searches can&apos;t
                  use age, gender, family, religion, nationality, health or looks.
                </Notice>
              ) : null}
              {!search.semantic && search.input.query && search.understood?.text !== "" ? (
                <Notice title="Matched by keywords">
                  Lynx&apos;s search is unavailable right now, so these profiles contain your words.
                  Search again in a few minutes for results ranked by meaning.
                </Notice>
              ) : null}

              <div className="flex flex-wrap items-baseline justify-between gap-gap-sm">
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="text-small text-text-secondary tabular">
                    {plural(search.candidates.length, "candidate", "candidates")}
                    {search.rerank === "done" ? " · top 20 ordered by Lynx" : ""}
                    {quota
                      ? ` · ${quota.used} of ${quota.limit} profile views used in the last 24 hours`
                      : ""}
                  </p>
                  {understood ? (
                    <p className="text-small [overflow-wrap:anywhere] text-text-secondary">
                      Lynx read: {understood}
                    </p>
                  ) : null}
                </div>
                {params.q || filtered ? (
                  <Link
                    href={job ? `/recruiter/search?job=${job.id}` : "/recruiter/search"}
                    className="text-label text-text-primary underline-offset-4 hover:underline"
                  >
                    Clear search
                  </Link>
                ) : null}
              </div>

              <RerankRunner
                key={search.id}
                searchId={search.id}
                state={search.rerank}
                error={search.rerankError}
              />

              {search.candidates.length === 0 ? (
                <EmptyState
                  title="No candidates match yet."
                  description="Try fewer filters or other words. Candidates appear here once they choose to be visible to recruiters and Lynx has read their CV."
                />
              ) : (
                <ul className="grid gap-4 md:grid-cols-2" aria-label="Candidates">
                  {search.candidates.map((c) => (
                    <CandidateCard
                      key={c.candidateId}
                      c={c}
                      href={`/recruiter/candidates/${c.candidateId}?search=${search.id}`}
                      actions={
                        <ShortlistMenu
                          candidateId={c.candidateId}
                          name={c.shortName}
                          shortlists={shortlists}
                        />
                      }
                    />
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}

/**
 * Lynx's tools for recruiters (chunk 7.4, ADR 0015). The model asks for them
 * (services/ai/lynx_ai/lynx_recruiter.py); they run here for the recruiter's
 * own company, with the same limits as the pages.
 *
 * What the model gets about a person is what the recruiter may already see on
 * the search results or in an application, without the full name or contact
 * details. No tool opens a full profile (ADR 0014), and none changes a stage,
 * publishes or messages anyone: people decide that on the pages (AI-05).
 */
import type { FastifyBaseLogger } from "fastify"
import type { z } from "zod"

import {
  COUNTRIES,
  EDUCATION_LEVELS,
  EXPERIENCE_LEVELS,
  type VISA_STATUSES,
} from "../../shared/candidate.js"
import { CvData } from "../../shared/cv.js"
import { CV_SECTIONS, getSection, sectionText } from "../../shared/cv-edit.js"
import {
  isLynxRecruiterTool,
  type LynxCandidateItem,
  type LynxJobDraft,
  LynxRecruiterToolArgs,
  type LynxRecruiterToolName,
} from "../../shared/lynx.js"
import { PostingInput, publishProblems, salaryText } from "../../shared/postings.js"
import { type CandidateResult, SearchInput } from "../../shared/search.js"
import { AiError, type AiClient, type AiToolCall } from "../ai/client.js"
import { applicantInterviews, toSharedInterview } from "../applications/routes.js"
import type { ApplicantRow, ApplicationStore } from "../applications/store.js"
import type { InterviewStore } from "../interviews/store.js"
import { draftDescription } from "../postings/draft.js"
import { today } from "../postings/routes.js"
import type { PostingRow, PostingStore } from "../postings/store.js"
import type { CompanyRow } from "../recruiters/store.js"
import { runSearch, searchView } from "../search/run.js"
import type { SearchStore } from "../search/store.js"
import { guarded, refuse, type ToolOutcome } from "./area.js"
import { countryCode, JOB_DESCRIPTION_CHARS } from "./tools.js"

/** People in a search's card, and what the model reads of it. */
export const CARD_CANDIDATES = 5
/** Jobs and applicants listed at once. */
const LIST_MAX = 30
/** How much of a CV Lynx reads. */
const CV_CHARS = 8000

export type RecruiterToolDeps = {
  userId: string
  /** Null until they set up their company. */
  company: CompanyRow | null
  aiClient: AiClient
  postings: PostingStore
  applications: ApplicationStore
  searches: SearchStore
  interviews: InterviewStore | undefined
  log: FastifyBaseLogger
}

/**
 * Sent with every person: a name doesn't tell anyone's gender (AI-05), and
 * the model keeps to it better here than from its prompt alone.
 */
const PRONOUN = "they"
const NO_COMPANY = "They haven't set up their company yet; they can at /recruiter/company."
const NOT_APPROVED =
  "The Hyperlynx team hasn't approved their company, so candidates and applicants are closed to them; they can see where it stands at /recruiter/company. They can still draft jobs."
const NO_JOB = "Their company has no job with that id; my_jobs lists them."

/** First name and initial, as the search results show people (public.candidate_search_page). */
export function shortName(fullName: string | null): string {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return "Candidate"
  return parts.length === 1 ? parts[0]! : `${parts[0]} ${parts.at(-1)![0]!.toUpperCase()}.`
}

/** The text without emails, phone numbers and the person's full name. */
export function withoutContacts(text: string, fullName: string | null): string {
  const name = fullName?.trim()
  const named = name?.includes(" ") ? text.replaceAll(name, shortName(name)) : text
  return named
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email left out]")
    .replace(/\+?\d[\d\s().-]{7,}\d/g, (match) =>
      // Nine digits or more, unless they start with a year ("2021-06 - 2023-08").
      match.replace(/\D/g, "").length > 8 && !/^(?:19|20)\d\d\D/.test(match)
        ? "[phone left out]"
        : match
    )
}

/** Whether they may work there, never citizenship (AI-06). */
const WORK_RIGHTS: Record<keyof typeof VISA_STATUSES, string> = {
  needs_sponsorship: "needs a work visa or sponsorship",
  has_permit: "already allowed to work there",
  citizen: "already allowed to work there",
  not_sure: "not sure",
}

const label = (labels: Record<string, string>, key: string | null) =>
  key ? (labels[key] ?? key) : null

const country = (code: string | null) => label(COUNTRIES, code)

const placeOf = (job: Pick<PostingRow, "city" | "country" | "remote">) =>
  [[job.city, country(job.country)].filter(Boolean).join(", "), job.remote ? "remote" : null]
    .filter(Boolean)
    .join(", ") || null

export const toCandidateItem = (c: CandidateResult): LynxCandidateItem => ({
  id: c.candidateId,
  name: c.shortName,
  headline: c.headline ?? c.targetRoles[0] ?? null,
  location: c.location,
  yearsExperience: c.yearsExperience,
  skills: c.skills.slice(0, 5),
  verified: c.verified,
})

function applicantSummary(row: ApplicantRow) {
  return {
    application_id: row.id,
    name: shortName(row.candidate.full_name),
    pronoun: PRONOUN,
    stage: row.withdrawn_at ? "withdrawn by the candidate" : row.stage,
    applied: row.created_at.slice(0, 10),
    experience: label(EXPERIENCE_LEVELS, row.candidate.experience_level),
    target_roles: row.candidate.target_roles,
    location: row.candidate.current_location,
    page: `/recruiter/jobs/${row.posting_id}/applicants?applicant=${row.id}`,
  }
}

const stageCounts = (rows: ApplicantRow[]) => {
  const open = rows.filter((r) => !r.withdrawn_at)
  const count = (stage: string) => open.filter((r) => r.stage === stage).length
  return {
    new: count("new"),
    shortlisted: count("shortlisted"),
    hired: count("hired"),
    rejected: count("rejected"),
    withdrawn: rows.length - open.length,
  }
}

type Args<K extends LynxRecruiterToolName> = z.infer<(typeof LynxRecruiterToolArgs)[K]>
type Company = CompanyRow
type Tools = {
  [K in LynxRecruiterToolName]: (
    args: Args<K>,
    deps: RecruiterToolDeps,
    company: Company
  ) => Promise<ToolOutcome>
}

const tools: Tools = {
  async my_jobs(args, deps, company) {
    const rows = (await deps.postings.list(company.id)).filter(
      (job) => !args.status || job.status === args.status
    )
    return {
      result: {
        total: rows.length,
        jobs: rows.slice(0, LIST_MAX).map((job) => ({
          id: job.id,
          title: job.title,
          status: job.status,
          place: placeOf(job),
          applicants: job.applicant_count ?? 0,
          deadline: job.deadline,
          page: `/recruiter/jobs/${job.id}`,
        })),
      },
    }
  },

  async read_job(args, deps, company) {
    const job = await deps.postings.get(company.id, args.job_id)
    if (!job) return refuse(NO_JOB)
    const approved = company.status === "approved"
    const applicants = approved ? await deps.applications.listForPosting(company.id, job.id) : null
    const problems = publishProblems(job, today())
    return {
      result: {
        id: job.id,
        title: job.title,
        status: job.status,
        place: placeOf(job),
        employment_type: job.employment_type,
        seniority: job.seniority,
        salary: salaryText(job.salary_min, job.salary_max, job.salary_currency, job.salary_period),
        deadline: job.deadline,
        questions: job.screening_questions,
        asks_for_lynx_interview: job.require_interview,
        description: job.description.slice(0, JOB_DESCRIPTION_CHARS) || null,
        applicants: applicants ? stageCounts(applicants) : "hidden until the company is approved",
        before_it_can_be_published:
          job.status === "published"
            ? []
            : [
                ...(approved ? [] : ["the Hyperlynx team approves the company"]),
                ...(problems.includes("description_too_short") ? ["a longer description"] : []),
                ...(problems.includes("deadline_passed") ? ["a deadline that hasn't passed"] : []),
              ],
        page: `/recruiter/jobs/${job.id}`,
        applicants_page: `/recruiter/jobs/${job.id}/applicants`,
      },
    }
  },

  async list_applicants(args, deps, company) {
    if (company.status !== "approved") return refuse(NOT_APPROVED)
    const job = await deps.postings.get(company.id, args.job_id)
    if (!job) return refuse(NO_JOB)
    const all = await deps.applications.listForPosting(company.id, job.id)
    const rows = args.stage ? all.filter((r) => !r.withdrawn_at && r.stage === args.stage) : all
    return {
      result: {
        job: job.title,
        by_stage: stageCounts(all),
        applicants: rows.slice(0, LIST_MAX).map(applicantSummary),
        not_listed: Math.max(0, rows.length - LIST_MAX),
        page: `/recruiter/jobs/${job.id}/applicants`,
      },
    }
  },

  async read_applicant(args, deps, company) {
    if (company.status !== "approved") return refuse(NOT_APPROVED)
    const row = await deps.applications.getForCompany(company.id, args.application_id)
    if (!row) return refuse("No application with that id; list_applicants gives them.")
    const clean = (text: string) => withoutContacts(text, row.candidate.full_name)
    const cv = row.cv ? CvData.safeParse(row.cv.data) : null
    const { latest, jobInterview } = await applicantInterviews(row, deps.interviews)
    const verification = latest ? toSharedInterview(latest) : null
    const scores = (skills: { label: string; score: number }[]) =>
      Object.fromEntries(skills.map((s) => [s.label, s.score]))
    let left = CV_CHARS
    return {
      result: {
        ...applicantSummary(row),
        job: row.posting_title,
        education: label(EDUCATION_LEVELS, row.candidate_details.education_level),
        work_authorization: label(WORK_RIGHTS, row.candidate_details.visa_status),
        wants_to_work_in: row.candidate_details.countries.map(country),
        note: row.note ? clean(row.note) : null,
        answers: row.answers.map((a) => ({ question: a.question, answer: clean(a.answer) })),
        cv: cv?.success
          ? {
              headline: cv.data.basics.headline ? clean(cv.data.basics.headline) : null,
              sections: Object.fromEntries(
                (Object.keys(CV_SECTIONS) as (keyof typeof CV_SECTIONS)[])
                  .filter((section) => section !== "basics")
                  .map((section) => {
                    const text = clean(sectionText(section, getSection(cv.data, section)))
                    const kept = text.slice(0, Math.max(0, left))
                    left -= kept.length
                    return [section, kept] as const
                  })
                  .filter(([, text]) => text)
              ),
              cut_short: left <= 0,
            }
          : "no CV to read",
        interview_for_this_job: jobInterview
          ? {
              score: jobInterview.score,
              skills: scores(jobInterview.skills),
              ended_early: jobInterview.status === "abandoned",
              proctoring: jobInterview.integrity,
            }
          : null,
        verification_interview: verification
          ? {
              score: verification.score,
              skills: scores(verification.skills),
              lynx_verified: verification.verifiedUntil !== null,
              proctoring: verification.integrity,
            }
          : null,
      },
    }
  },

  async search_candidates(args, deps, company) {
    if (company.status !== "approved") return refuse(NOT_APPROVED)
    const input = SearchInput.parse({ query: args.query, postingId: args.job_id ?? null })
    const row = await runSearch(deps, { userId: deps.userId, companyId: company.id }, input)
    if (!row) return refuse(NO_JOB)
    const view = await searchView(row, deps.searches, deps.postings)
    const items = view.candidates.slice(0, CARD_CANDIDATES).map(toCandidateItem)
    const result = {
      total: view.candidates.length,
      understood: view.understood
        ? {
            words: view.understood.text,
            countries: view.understood.countries.map(country),
            min_years: view.understood.minYears,
            verified_only: view.understood.verifiedOnly,
          }
        : "only as keywords, so the order is rougher than usual",
      left_out_of_the_search: view.understood?.ignored ?? [],
      candidates: items.map(({ id: _id, ...item }) => ({ ...item, pronoun: PRONOUN })),
      shown_to_recruiter: items.length > 0,
      next_step: items.length
        ? "The recruiter opens a profile from the list, and invites the person from there. You can't invite or contact anyone."
        : undefined,
    }
    if (!items.length) return { result }
    return {
      result,
      card: {
        kind: "candidates",
        searchId: row.id,
        query: args.query,
        postingId: input.postingId,
        total: view.candidates.length,
        // Read live each time (recruiter.ts), never stored with the chat.
        items: null,
      },
    }
  },

  async draft_job(args, deps, company) {
    const code = args.country ? countryCode(args.country) : null
    if (args.country && !code) {
      return refuse(`"${args.country}" isn't a country jobs can be in here; ask which one it is.`)
    }
    if (!code && !args.remote) {
      return refuse("Ask which country the job is in, or whether it is remote.")
    }
    const details = {
      title: args.title,
      employmentType: args.employment_type,
      seniority: args.seniority,
      field: args.field,
      country: code as LynxJobDraft["country"] & PostingInput["country"],
      city: args.city || null,
      remote: args.remote,
    }
    const draft = await written(() =>
      draftDescription(deps.aiClient, deps.userId, company, {
        ...details,
        salary: null,
        notes: args.notes,
      })
    )
    if ("error" in draft) return refuse(draft.error)
    return {
      result: {
        drafted: true,
        description: draft.description,
        left_out_as_unfair: draft.leftOut,
        next_step:
          "Shown as a card: nothing is saved until they press Save as a draft. The draft has no pay in it, even if they gave it: say that they set the pay, deadline and questions in the job form after saving.",
      },
      card: {
        kind: "job_draft",
        job: { ...details, description: draft.description },
        leftOut: draft.leftOut,
        status: "proposed",
      },
    }
  },

  async improve_job(args, deps, company) {
    const job = await deps.postings.get(company.id, args.job_id)
    if (!job) return refuse(NO_JOB)
    if (!job.description.trim()) {
      return refuse("That job has no description yet; they can draft one on its page.")
    }
    const salary = salaryText(
      job.salary_min,
      job.salary_max,
      job.salary_currency,
      job.salary_period
    )
    const draft = await written(() =>
      draftDescription(
        deps.aiClient,
        deps.userId,
        company,
        {
          title: job.title,
          employmentType: job.employment_type as PostingInput["employmentType"],
          seniority: job.seniority as PostingInput["seniority"],
          field: job.field as PostingInput["field"],
          country: job.country as PostingInput["country"],
          city: job.city,
          remote: job.remote,
          salary,
          notes: args.instruction,
        },
        job.description
      )
    )
    if ("error" in draft) return refuse(draft.error)
    if (draft.description.trim() === job.description.trim()) {
      return refuse("The rewrite came out the same as the description; nothing to show.")
    }
    const live = job.status === "published"
    return {
      result: {
        drafted: true,
        description: draft.description,
        left_out_as_unfair: draft.leftOut,
        next_step: live
          ? "Shown as a card: pressing Apply changes the live job candidates see."
          : "Shown as a card: nothing changes until they press Apply.",
      },
      card: {
        kind: "job_edit",
        postingId: job.id,
        title: job.title,
        live,
        updatedAt: job.updated_at,
        before: job.description,
        after: draft.description,
        leftOut: draft.leftOut,
        status: "proposed",
      },
    }
  },
}

/** A draft from job_draft, or why there is none, in words Lynx can repeat. */
async function written(draft: () => ReturnType<typeof draftDescription>) {
  try {
    return await draft()
  } catch (error) {
    if (error instanceof AiError && error.code === "capped") {
      return { error: "They have used today's job drafts; they can write it in the job form." }
    }
    return { error: "The draft failed; they can try again or write it in the job form." }
  }
}

/** Runs one tool the model called, for a recruiter. */
export async function runRecruiterTool(
  call: AiToolCall,
  deps: RecruiterToolDeps
): Promise<ToolOutcome> {
  const { name } = call
  if (!isLynxRecruiterTool(name)) return refuse(`There is no tool called ${name}.`)
  return guarded(name, LynxRecruiterToolArgs[name], call.args, (args) => {
    if (!deps.company) return Promise.resolve(refuse(NO_COMPANY))
    // The schema of this very tool checked the arguments just above.
    const run = tools[name] as (
      args: unknown,
      deps: RecruiterToolDeps,
      company: Company
    ) => Promise<ToolOutcome>
    return run(args, deps, deps.company)
  })
}

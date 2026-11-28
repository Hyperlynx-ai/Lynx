// GENERATED from packages/shared/src/postings.ts by scripts/shared-sync.mjs.
// Do not edit: change the original and run `pnpm shared:sync`.

import { z } from "zod"

import { CountryCode } from "./candidate.js"
import { FieldOfWork } from "./jobs.js"

/**
 * Recruiters' job postings (chunk 4.2, ADR 0012): the job form, statuses
 * and what publishing needs. Values match the check constraints in
 * supabase/migrations/*_job_postings.sql.
 */

export const POSTING_TYPES = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Contract",
  internship: "Internship",
  temporary: "Temporary",
} as const

export const SENIORITIES = {
  entry: "Entry level",
  mid: "Mid level",
  senior: "Senior",
} as const

export const POSTING_STATUSES = {
  draft: "Draft",
  published: "Published",
  closed: "Closed",
} as const

export const SALARY_PERIODS = { month: "Per month", year: "Per year" } as const

/** Currencies offered in the job form (ISO 4217), Gulf and India first. */
export const CURRENCIES = [
  "AED",
  "SAR",
  "QAR",
  "OMR",
  "KWD",
  "BHD",
  "INR",
  "EUR",
  "GBP",
  "CHF",
  "USD",
  "SGD",
  "AUD",
  "CAD",
] as const

const keys = <T extends Record<string, string>>(o: T) =>
  Object.keys(o) as [keyof T & string, ...(keyof T & string)[]]

export const PostingType = z.enum(keys(POSTING_TYPES))
export const Seniority = z.enum(keys(SENIORITIES))
export const PostingStatus = z.enum(keys(POSTING_STATUSES))
export type PostingStatus = z.infer<typeof PostingStatus>
export const SalaryPeriod = z.enum(keys(SALARY_PERIODS))
export const Currency = z.enum(CURRENCIES)

/** Up to three questions candidates answer when they apply. */
export const MAX_SCREENING_QUESTIONS = 3
export const ScreeningQuestion = z.string().trim().min(5).max(200)

/** Publishing needs a description at least this long. */
export const MIN_PUBLISHED_DESCRIPTION = 100

const money = z.number().min(0).max(999_999_999).nullable()

/** The job form. Drafts and published jobs share it; publishing adds publishProblems(). */
export const PostingInput = z
  .object({
    title: z.string().trim().min(1).max(200),
    employmentType: PostingType,
    field: FieldOfWork,
    seniority: Seniority,
    country: CountryCode.nullable(),
    city: z.string().trim().max(120).nullable(),
    remote: z.boolean(),
    salaryMin: money,
    salaryMax: money,
    salaryCurrency: Currency.nullable(),
    salaryPeriod: SalaryPeriod.nullable(),
    description: z.string().trim().max(20000),
    deadline: z.iso.date().nullable(),
    screeningQuestions: z.array(ScreeningQuestion).max(MAX_SCREENING_QUESTIONS),
    requireInterview: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (!v.remote && !v.country) {
      ctx.addIssue({
        code: "custom",
        path: ["country"],
        message: "Choose a country, or mark the job remote.",
      })
    }
    if (v.salaryMin !== null && v.salaryMax !== null && v.salaryMax < v.salaryMin) {
      ctx.addIssue({
        code: "custom",
        path: ["salaryMax"],
        message: "The maximum is below the minimum.",
      })
    }
    if ((v.salaryMin !== null || v.salaryMax !== null) && (!v.salaryCurrency || !v.salaryPeriod)) {
      ctx.addIssue({
        code: "custom",
        path: ["salaryCurrency"],
        message: "Choose the currency and period.",
      })
    }
  })
export type PostingInput = z.infer<typeof PostingInput>

/** Why a job can't be published yet (empty when it can). `today` is YYYY-MM-DD. */
export function publishProblems(
  v: Pick<PostingInput, "description" | "deadline">,
  today: string
): ("description_too_short" | "deadline_passed")[] {
  const problems: ("description_too_short" | "deadline_passed")[] = []
  if (v.description.trim().length < MIN_PUBLISHED_DESCRIPTION)
    problems.push("description_too_short")
  if (v.deadline && v.deadline < today) problems.push("deadline_passed")
  return problems
}

/** "AED 8,000–12,000 a month" (same wording as the database's salary_text). */
export function salaryText(
  min: number | null,
  max: number | null,
  currency: string | null,
  period: string | null
): string | null {
  if (!currency || (min === null && max === null)) return null
  const n = (x: number) => new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 }).format(x)
  const amount =
    min !== null && max !== null && min !== max
      ? `${n(min)}–${n(max)}`
      : min !== null && max === null
        ? `from ${n(min)}`
        : min === null
          ? `up to ${n(max!)}`
          : n(min)
  return `${currency} ${amount}${period === "month" ? " a month" : period === "year" ? " a year" : ""}`
}

/** What "Draft with Lynx" sends: the job's details and the recruiter's notes. */
export const JobDraftInput = z.object({
  title: z.string().trim().min(1).max(200),
  employmentType: PostingType,
  field: FieldOfWork,
  seniority: Seniority,
  country: CountryCode.nullable(),
  city: z.string().trim().max(120).nullable(),
  remote: z.boolean(),
  salary: z.string().trim().max(120).nullable(),
  notes: z.string().trim().max(3000),
})
export type JobDraftInput = z.infer<typeof JobDraftInput>

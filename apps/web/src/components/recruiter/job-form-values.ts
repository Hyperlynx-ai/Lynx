import type { Posting } from "@/lib/recruiter/jobs"

/**
 * The job form's values and their defaults. Kept out of job-form.tsx (a
 * client module) so server pages can use them.
 */
export type JobFormValues = {
  title: string
  employmentType: string
  field: string
  seniority: string
  country: string
  city: string
  remote: boolean
  salaryMin: string
  salaryMax: string
  salaryCurrency: string
  salaryPeriod: string
  description: string
  deadline: string
  screeningQuestions: string[]
  requireInterview: boolean
}

export const EMPTY_JOB: JobFormValues = {
  title: "",
  employmentType: "full_time",
  field: "",
  seniority: "entry",
  country: "",
  city: "",
  remote: false,
  salaryMin: "",
  salaryMax: "",
  salaryCurrency: "AED",
  salaryPeriod: "month",
  description: "",
  deadline: "",
  screeningQuestions: [],
  requireInterview: false,
}

export function valuesFrom(job: Posting): JobFormValues {
  return {
    title: job.title,
    employmentType: job.employmentType,
    field: job.field,
    seniority: job.seniority,
    country: job.country ?? "",
    city: job.city ?? "",
    remote: job.remote,
    salaryMin: job.salaryMin === null ? "" : String(job.salaryMin),
    salaryMax: job.salaryMax === null ? "" : String(job.salaryMax),
    salaryCurrency: job.salaryCurrency ?? "AED",
    salaryPeriod: job.salaryPeriod ?? "month",
    description: job.description,
    deadline: job.deadline ?? "",
    screeningQuestions: job.screeningQuestions,
    requireInterview: job.requireInterview,
  }
}

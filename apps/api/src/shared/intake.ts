// GENERATED from packages/shared/src/intake.ts by scripts/shared-sync.mjs.
// Do not edit: change the original and run `pnpm shared:sync`.

import { z } from "zod"

/**
 * The intake form of the Academy's Core Program (chunk 9.3, ADR 0017): what a
 * customer tells us, what has to be there before the 14 days start, and how
 * Lynx's reading of their documents fills it in. The codes are the ones in
 * supabase/migrations/*_intakes.sql.
 *
 * Drafts are saved as people type, so every text may be empty; missingIn()
 * says what is still needed.
 */

/** From the day everything is in to the day the results are released. */
export const DELIVERY_DAYS = 14
/** One CV per job posting. */
export const TARGET_COUNT = 3
/** A posting shorter than this has no requirements to write a CV for. */
export const MIN_POSTING = 200
/** Wording of the consents on the form; bump it when a text changes. */
export const INTAKE_CONSENT_VERSION = "2027-01-02"

export const INTAKE_STEPS = {
  documents: "Your documents",
  about: "About you",
  targets: "Jobs you want",
  jobs: "Your experience",
  questions: "Lynx's questions",
  send: "Check and send",
} as const
export type IntakeStep = keyof typeof INTAKE_STEPS

export const UAE_STATUSES = {
  none: "I'm not in the UAE",
  employment: "UAE employment visa",
  dependent: "UAE dependent or spouse visa",
  visit: "UAE visit visa",
  long_term: "Long-term residency (such as a Golden Visa)",
  other: "Something else",
} as const

export const START_WITHIN = {
  "3_months": "Within 3 months",
  "6_months": "3 to 6 months",
  "12_months": "6 to 12 months",
  exploring: "I'm exploring, no fixed date",
} as const

export const WEEKLY_HOURS = {
  under_3: "Under 3",
  "3_to_5": "3 to 5",
  "5_to_10": "5 to 10",
  over_10: "More than 10",
} as const

type Keys<T> = [keyof T & string, ...(keyof T & string)[]]
const oneOf = <T extends object>(options: T) => z.enum(Object.keys(options) as Keys<T>).nullable()
const line = z.string().max(200)
const block = z.string().max(3000)
const count = (max: number) => z.number().int().min(0).max(max).nullable()

export const IntakeAbout = z.object({
  /** As in the passport. Never sent to a model (AI-06), like the nationality. */
  passportName: line,
  nationality: line,
  phone: z.string().max(40),
  city: line,
  linkedinUrl: z.string().max(300),
  uaeStatus: oneOf(UAE_STATUSES),
  experienceYears: z.number().min(0).max(60).nullable(),
  noticeDays: count(730),
  weeklyHours: oneOf(WEEKLY_HOURS),
  /** "Anything else we should know?" */
  notes: block,
})
export type IntakeAbout = z.infer<typeof IntakeAbout>

export const IntakeTarget = z.object({
  title: line,
  company: line,
  link: z.string().max(1000),
  /** The text of the job posting. */
  posting: z.string().max(15_000),
  /** "Why does this job suit you?" */
  fit: block,
})
export type IntakeTarget = z.infer<typeof IntakeTarget>

export const IntakeGoals = z.object({
  startWithin: oneOf(START_WITHIN),
  targetPackage: line,
  /** Salaries are for the team; they are never sent to a model. */
  currentPackage: line,
  /** The last three months. */
  applications: count(9999),
  replies: count(9999),
  interviews: count(9999),
})
export type IntakeGoals = z.infer<typeof IntakeGoals>

/** One job they held. The four long answers are the team's questions. */
export const IntakeJob = z.object({
  key: z.string().regex(/^[a-z0-9-]{1,40}$/),
  title: line,
  company: line,
  location: line,
  start: z.string().max(60),
  end: z.string().max(60),
  scope: block,
  team: block,
  tools: block,
  results: block,
})
export type IntakeJob = z.infer<typeof IntakeJob>

/** A question of Lynx about something their documents leave open. */
export const IntakeQuestion = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  question: z.string().max(400),
  why: z.string().max(300),
  answer: block,
  /** "This doesn't apply to me": nobody has to write "N/A". */
  skipped: z.boolean(),
})
export type IntakeQuestion = z.infer<typeof IntakeQuestion>

export const IntakeAnswers = z.object({
  about: IntakeAbout,
  targets: z.array(IntakeTarget).length(TARGET_COUNT),
  /** Which of the three titles the LinkedIn document and the roadmap follow. */
  mainTarget: z
    .number()
    .int()
    .min(0)
    .max(TARGET_COUNT - 1),
  goals: IntakeGoals,
  jobs: z.array(IntakeJob).max(20),
  questions: z.array(IntakeQuestion).max(12),
})
export type IntakeAnswers = z.infer<typeof IntakeAnswers>

/** What the page saves while somebody types: the parts they changed. */
export const IntakeChanges = IntakeAnswers.omit({ questions: true })
  .extend({
    /** Only the answers: nobody can rewrite a question. */
    questions: z.array(IntakeQuestion.pick({ id: true, answer: true, skipped: true })).max(12),
  })
  .partial()
export type IntakeChanges = z.infer<typeof IntakeChanges>

export function applyChanges(answers: IntakeAnswers, changes: IntakeChanges): IntakeAnswers {
  const { questions, ...parts } = changes
  const given = new Map(questions?.map((q) => [q.id, q]))
  return {
    ...answers,
    ...parts,
    questions: answers.questions.map((q) => ({ ...q, ...given.get(q.id) })),
  }
}

export const emptyTarget = (): IntakeTarget => ({
  ...{ title: "", company: "", link: "", posting: "", fit: "" },
})

/** A new form, with what we know about the customer already. */
export function newAnswers(known: {
  name?: string | null
  phone?: string | null
  city?: string | null
  linkedinUrl?: string | null
  titles?: string[]
}): IntakeAnswers {
  const cut = (text: string | null | undefined, max: number) => (text ?? "").trim().slice(0, max)
  return {
    about: {
      passportName: cut(known.name, 200),
      nationality: "",
      phone: cut(known.phone, 40),
      city: cut(known.city, 200),
      linkedinUrl: cut(known.linkedinUrl, 300),
      uaeStatus: null,
      experienceYears: null,
      noticeDays: null,
      weeklyHours: null,
      notes: "",
    },
    targets: Array.from({ length: TARGET_COUNT }, (_, i) => ({
      ...emptyTarget(),
      title: cut(known.titles?.[i], 200),
    })),
    mainTarget: 0,
    goals: {
      ...{ startWithin: null, targetPackage: "", currentPackage: "" },
      ...{ applications: null, replies: null, interviews: null },
    },
    jobs: [],
    questions: [],
  }
}

const PHONE = /^\+[0-9][0-9 ()-]{7,24}$/
const LINKEDIN = /^(https?:\/\/)?([a-z]{2,3}\.)?linkedin\.com\/(in|pub)\/[^\s/]+/i

export type Missing = {
  step: IntakeStep
  /** The id of the field on that step. */
  field: string
  text: string
}

/** The jobs whose scope and results the CVs can't do without. */
const DETAILED_JOBS = 2

/** What is still needed before the form can be sent, in the order of the steps. */
export function missingIn(
  answers: IntakeAnswers,
  has: { cv: boolean; linkedin: boolean; read: boolean }
): Missing[] {
  const missing: Missing[] = []
  const need = (ok: unknown, step: IntakeStep, field: string, text: string) => {
    if (!ok) missing.push({ step, field, text })
  }
  const { about, goals } = answers
  need(has.cv, "documents", "cv", "Your CV")
  need(has.linkedin, "documents", "linkedin", "The PDF of your LinkedIn profile")
  need(about.passportName.trim(), "about", "passportName", "Your name as in your passport")
  need(about.nationality.trim(), "about", "nationality", "Your nationality")
  need(
    PHONE.test(about.phone.trim()),
    "about",
    "phone",
    "Your WhatsApp number with its country code, like +971 50 123 4567"
  )
  need(about.city.trim(), "about", "city", "The city and country you live in")
  need(
    LINKEDIN.test(about.linkedinUrl.trim()),
    "about",
    "linkedinUrl",
    "The address of your LinkedIn profile (linkedin.com/in/…)"
  )
  need(about.uaeStatus, "about", "uaeStatus", "Your visa status in the UAE")
  need(about.experienceYears !== null, "about", "experienceYears", "Your years of experience")
  need(about.noticeDays !== null, "about", "noticeDays", "Your notice period")
  need(about.weeklyHours, "about", "weeklyHours", "The hours you have each week")
  answers.targets.forEach((target, i) => {
    need(target.title.trim(), "targets", `title-${i}`, `The title of job ${i + 1}`)
    need(
      target.posting.trim().length >= MIN_POSTING,
      "targets",
      `posting-${i}`,
      `The full text of job posting ${i + 1}`
    )
  })
  need(goals.targetPackage.trim(), "targets", "targetPackage", "The pay you're aiming for")
  need(goals.startWithin, "targets", "startWithin", "When you want to start")
  need(has.read, "jobs", "read", "Lynx still has to read your documents")
  answers.jobs.forEach((job, i) => {
    const name = job.title.trim() || job.company.trim() || `job ${i + 1}`
    need(job.title.trim(), "jobs", `${job.key}-title`, `The title of ${name}`)
    if (i >= DETAILED_JOBS) return
    need(job.scope.trim(), "jobs", `${job.key}-scope`, `What you were responsible for as ${name}`)
    need(job.results.trim(), "jobs", `${job.key}-results`, `Your best result as ${name}`)
  })
  const open = answers.questions.filter((q) => !q.skipped && !q.answer.trim()).length
  need(
    open === 0,
    "questions",
    "questions",
    open === 1 ? "An answer to one of Lynx's questions" : `Answers to ${open} of Lynx's questions`
  )
  return missing
}

/** What services/ai found in the CV, the LinkedIn profile and the postings. */
export type IntakeReading = {
  jobs: Omit<IntakeJob, "key">[]
  questions: Pick<IntakeQuestion, "question" | "why">[]
}

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")
const sameJob = (a: Pick<IntakeJob, "title" | "company">, b: typeof a) =>
  plain(a.company) === plain(b.company) && plain(a.title) === plain(b.title)

/**
 * Puts Lynx's reading into the form. What the customer wrote always stays: a
 * second reading, after they changed a document, only fills empty fields, adds
 * jobs that are new, and replaces the questions nobody has answered yet.
 */
export function applyReading(
  answers: IntakeAnswers,
  reading: IntakeReading,
  newId: () => string
): IntakeAnswers {
  const jobs = answers.jobs.map((job) => {
    const read = reading.jobs.find((found) => sameJob(found, job))
    if (!read) return job
    const filled = { ...job }
    for (const field of Object.keys(read) as (keyof typeof read)[]) {
      if (!filled[field].trim()) filled[field] = read[field]
    }
    return filled
  })
  for (const found of reading.jobs) {
    if (!jobs.some((job) => sameJob(found, job))) jobs.push({ key: newId(), ...found })
  }
  const kept = answers.questions.filter((q) => q.skipped || q.answer.trim())
  const asked = reading.questions
    .filter((q) => !kept.some((old) => plain(old.question) === plain(q.question)))
    .map((q) => ({ id: newId(), ...q, answer: "", skipped: false }))
  return {
    ...answers,
    jobs: jobs.slice(0, 20),
    questions: [...kept, ...asked].slice(0, 12),
  }
}

/** Where a customer stands, for them and for the team. */
export const IntakeStage = z.enum(["form", "waiting", "working"])
export type IntakeStage = z.infer<typeof IntakeStage>

/** What the team's pages call each stage. */
export const INTAKE_STAGES: Record<IntakeStage, string> = {
  form: "Filling in the form",
  waiting: "Waiting for an answer",
  working: "In progress",
}

/** The database stops the clock exactly while a question is open. */
export function stageOf(intake: {
  status: "draft" | "submitted"
  pausedAt: string | null
}): IntakeStage {
  if (intake.status === "draft") return "form"
  return intake.pausedAt ? "waiting" : "working"
}

/** The delivery date as it stands now: while we wait, it moves with every day. */
export function expectedDelivery(
  intake: { dueAt: string | null; pausedAt: string | null },
  now = Date.now()
): Date | null {
  if (!intake.dueAt) return null
  const waited = intake.pausedAt ? Math.max(0, now - Date.parse(intake.pausedAt)) : 0
  return new Date(Date.parse(intake.dueAt) + waited)
}

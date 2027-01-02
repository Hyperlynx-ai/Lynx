import { z } from "zod"

import type { CvData } from "../../shared/cv.js"
import {
  expectedDelivery,
  IntakeAnswers,
  IntakeStage,
  INTAKE_STEPS,
  missingIn,
  stageOf,
  type IntakeStep,
} from "../../shared/intake.js"
import type { CurrentCv, IntakeRow, QuestionRow } from "./store.js"

export const TeamQuestion = z.object({
  id: z.string(),
  question: z.string(),
  askedAt: z.string(),
  answer: z.string().nullable(),
  answeredAt: z.string().nullable(),
})

export const MissingItem = z.object({
  step: z.enum(Object.keys(INTAKE_STEPS) as [IntakeStep, ...IntakeStep[]]),
  field: z.string(),
  text: z.string(),
})

/** A form as its customer sees it. */
export const Intake = z.object({
  stage: IntakeStage,
  answers: IntakeAnswers,
  missing: z.array(MissingItem),
  cv: z.object({ id: z.string(), fileName: z.string() }).nullable(),
  /** looksRight: the PDF names a LinkedIn profile, as LinkedIn's own file does. */
  linkedin: z.object({ fileName: z.string(), looksRight: z.boolean() }).nullable(),
  /** The documents haven't been read since they last changed. */
  toRead: z.boolean(),
  mayContact: z.boolean(),
  savedAt: z.string(),
  submittedAt: z.string().nullable(),
  /** As it stands today: it moves while we wait for the customer. */
  deliveryAt: z.string().nullable(),
  questions: z.array(TeamQuestion),
})

/** Which documents a reading is about. */
export const documentsOf = (row: IntakeRow, cv: CurrentCv) =>
  `${cv.versionId}:${row.linkedin_path ?? ""}`

const namesLinkedin = (data: CvData | null) =>
  data?.basics.links.some((link) => /linkedin\.com/i.test(link.url)) ?? false

export const toTeamQuestion = (q: QuestionRow): z.infer<typeof TeamQuestion> => ({
  id: q.id,
  question: q.question,
  askedAt: q.asked_at,
  answer: q.answer,
  answeredAt: q.answered_at,
})

export function missing(row: IntakeRow, cv: CurrentCv | null) {
  return missingIn(row.answers, {
    cv: Boolean(cv),
    linkedin: Boolean(row.linkedin_path),
    read: Boolean(cv) && row.read_from === documentsOf(row, cv!),
  })
}

export function toIntake(
  row: IntakeRow,
  cv: CurrentCv | null,
  questions: QuestionRow[]
): z.infer<typeof Intake> {
  return {
    stage: stageOf({ status: row.status, pausedAt: row.paused_at }),
    answers: row.answers,
    missing: row.status === "draft" ? missing(row, cv) : [],
    cv: cv && { id: cv.cvId, fileName: cv.fileName },
    linkedin: row.linkedin_name
      ? { fileName: row.linkedin_name, looksRight: namesLinkedin(row.linkedin_data) }
      : null,
    toRead: Boolean(cv && row.linkedin_path) && row.read_from !== documentsOf(row, cv!),
    mayContact: row.may_contact,
    savedAt: row.updated_at,
    submittedAt: row.submitted_at,
    deliveryAt:
      expectedDelivery({ dueAt: row.due_at, pausedAt: row.paused_at })?.toISOString() ?? null,
    questions: questions.map(toTeamQuestion),
  }
}

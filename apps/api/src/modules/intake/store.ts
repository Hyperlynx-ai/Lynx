import type { SupabaseClient } from "@supabase/supabase-js"

import type { CvData } from "../../shared/cv.js"
import type { IntakeAnswers } from "../../shared/intake.js"

/** Rows of supabase/migrations/*_intakes.sql. */
export type IntakeRow = {
  enrolment_id: string
  user_id: string
  status: "draft" | "submitted"
  answers: IntakeAnswers
  linkedin_path: string | null
  linkedin_name: string | null
  linkedin_data: CvData | null
  /** The documents the form was filled in from. */
  read_from: string | null
  /** The CV as it was when the form was sent. */
  cv_data: CvData | null
  may_contact: boolean
  consented_at: string
  submitted_at: string | null
  started_at: string | null
  due_at: string | null
  paused_at: string | null
  updated_at: string
}

export type QuestionRow = {
  id: string
  question: string
  asked_at: string
  answer: string | null
  answered_at: string | null
}

/** A customer's place in a programme they have joined. */
export type Place = { enrolment_id: string; name: string | null; phone: string | null }
/** The CV the customer uses on the site (the one for matching). */
export type CurrentCv = { cvId: string; versionId: string; fileName: string; data: CvData }
export type Documents = Partial<
  Pick<IntakeRow, "linkedin_path" | "linkedin_name" | "linkedin_data" | "read_from">
>
export type NewConsent = {
  kind: "programme_processing" | "offers_contact"
  granted: boolean
  text_version: string
}

/**
 * Intake forms and the team's questions (chunk 9.3). Uses the service role:
 * nobody else may touch these tables, so routes pass the signed-in user's id,
 * or check for an admin first.
 */
export interface IntakeStore {
  place(userId: string, programmeId: string): Promise<Place | null>
  get(enrolmentId: string): Promise<IntakeRow | null>
  /** Starts the form and logs the consents; a form that exists stays as it is. */
  start(
    row: Pick<IntakeRow, "enrolment_id" | "user_id" | "answers" | "may_contact">,
    consents: NewConsent[]
  ): Promise<void>
  /**
   * Changes a draft's answers and documents. `change` may run again when another
   * tab saved in between. Null: there is no draft (any more).
   */
  edit(
    enrolmentId: string,
    change: (answers: IntakeAnswers) => IntakeAnswers,
    documents?: Documents
  ): Promise<IntakeRow | null>
  submit(row: IntakeRow, cv: CurrentCv, days: number): Promise<boolean>
  /** Gives the form back to the customer. */
  reopen(enrolmentId: string): Promise<boolean>
  setMayContact(row: IntakeRow, consent: NewConsent): Promise<void>
  currentCv(userId: string): Promise<CurrentCv | null>
  /** From the profile: what the form doesn't have to ask again. */
  profile(
    userId: string
  ): Promise<{ phone: string | null; city: string | null; roles: string[] } | null>
  questions(enrolmentId: string): Promise<QuestionRow[]>
  /** Asks the customer, who sees it in the bell and on their page. */
  ask(row: IntakeRow, question: string, askedBy: string): Promise<void>
  /** False when it was answered or taken back already. */
  answer(enrolmentId: string, questionId: string, answer: string): Promise<boolean>
  takeBack(enrolmentId: string, questionId: string): Promise<boolean>
  /** A link to a file of theirs for a few minutes. */
  fileUrl(path: string, seconds: number): Promise<string | null>
  removeFile(path: string): Promise<void>
  exportFor(userId: string): Promise<(IntakeRow & { questions: QuestionRow[] })[]>
}

const COLUMNS =
  "enrolment_id, user_id, status, answers, linkedin_path, linkedin_name, linkedin_data, read_from," +
  " cv_data, may_contact, consented_at, submitted_at, started_at, due_at, paused_at, updated_at"
const QUESTION = "id, question, asked_at, answer, answered_at"
const DAY = 86_400_000

export function createSupabaseIntakeStore(db: SupabaseClient): IntakeStore {
  const files = () => db.storage.from("cvs")
  const questions = () => db.from("intake_questions")

  async function get(enrolmentId: string) {
    const { data, error } = await db
      .from("intakes")
      .select(COLUMNS)
      .eq("enrolment_id", enrolmentId)
      .maybeSingle()
    if (error) throw error
    return data as unknown as IntakeRow | null
  }
  async function consent(userId: string, rows: NewConsent[]) {
    const { error } = await db
      .from("consents")
      .insert(rows.map((row) => ({ ...row, user_id: userId })))
    if (error) throw error
  }

  return {
    get,
    async place(userId, programmeId) {
      const { data, error } = await db
        .from("enrolments")
        .select("id, name, phone")
        .eq("user_id", userId)
        .eq("programme_id", programmeId)
        .eq("status", "joined")
        .maybeSingle()
      if (error) throw error
      return data && { enrolment_id: data.id, name: data.name, phone: data.phone }
    },
    async start(row, consents) {
      const { data, error } = await db
        .from("intakes")
        .upsert(row, { onConflict: "enrolment_id", ignoreDuplicates: true })
        .select("enrolment_id")
      if (error) throw error
      // Two clicks are one consent.
      if (data.length) await consent(row.user_id, consents)
    },
    async edit(enrolmentId, change, documents = {}) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const row = await get(enrolmentId)
        if (row?.status !== "draft") return null
        const { data, error } = await db
          .from("intakes")
          .update({ answers: change(row.answers), ...documents })
          .eq("enrolment_id", enrolmentId)
          .eq("status", "draft")
          .eq("updated_at", row.updated_at)
          .select(COLUMNS)
        if (error) throw error
        if (data.length) return data[0] as unknown as IntakeRow
      }
      throw new Error("the form keeps changing")
    },
    async submit(row, cv, days) {
      const now = Date.now()
      const { data, error } = await db
        .from("intakes")
        .update({
          status: "submitted",
          submitted_at: new Date(now).toISOString(),
          cv_version_id: cv.versionId,
          cv_data: cv.data,
          // Sent a second time, the clock goes on; the database moves the date.
          ...(row.started_at
            ? {}
            : {
                started_at: new Date(now).toISOString(),
                due_at: new Date(now + days * DAY).toISOString(),
              }),
        })
        .eq("enrolment_id", row.enrolment_id)
        .eq("status", "draft")
        // What was checked is what is sent.
        .eq("updated_at", row.updated_at)
        .select("enrolment_id")
      if (error) throw error
      return data.length > 0
    },
    async reopen(enrolmentId) {
      const { data, error } = await db
        .from("intakes")
        .update({ status: "draft" })
        .eq("enrolment_id", enrolmentId)
        .eq("status", "submitted")
        .select("enrolment_id, user_id")
      if (error) throw error
      if (data[0]) {
        await db.from("notifications").insert({
          user_id: data[0].user_id,
          kind: "programme_question",
          title: "You can change your form again",
          body: "Correct what you need to, then send it once more. Your delivery date waits for it.",
          href: "/app/program",
        })
      }
      return data.length > 0
    },
    async setMayContact(row, given) {
      const { error } = await db
        .from("intakes")
        .update({ may_contact: given.granted })
        .eq("enrolment_id", row.enrolment_id)
      if (error) throw error
      await consent(row.user_id, [given])
    },
    async currentCv(userId) {
      const candidate = await db
        .from("candidates")
        .select("matching_cv_version_id")
        .eq("user_id", userId)
        .maybeSingle()
      if (candidate.error) throw candidate.error
      const chosen: string | null = candidate.data?.matching_cv_version_id ?? null
      // Nothing chosen (they deleted that CV): the newest that isn't for one job.
      const versions = db
        .from("cv_versions")
        .select("id, data, cv:cvs!inner (id, file_name)")
        .eq("user_id", userId)
      const { data, error } = await (
        chosen ? versions.eq("id", chosen) : versions.neq("source", "tailored")
      )
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw error
      const version = data as unknown as {
        id: string
        data: CvData
        cv: { id: string; file_name: string }
      } | null
      return version
        ? {
            cvId: version.cv.id,
            versionId: version.id,
            fileName: version.cv.file_name,
            data: version.data,
          }
        : null
    },
    async profile(userId) {
      const { data, error } = await db
        .from("candidates")
        .select("phone, current_location, target_roles")
        .eq("user_id", userId)
        .maybeSingle()
      if (error) throw error
      return data && { phone: data.phone, city: data.current_location, roles: data.target_roles }
    },
    async questions(enrolmentId) {
      const { data, error } = await questions()
        .select(QUESTION)
        .eq("enrolment_id", enrolmentId)
        .order("asked_at")
      if (error) throw error
      return data as QuestionRow[]
    },
    async ask(row, question, askedBy) {
      const { error } = await questions().insert({
        enrolment_id: row.enrolment_id,
        question,
        asked_by: askedBy,
      })
      if (error) throw error
      const told = await db.from("notifications").insert({
        user_id: row.user_id,
        kind: "programme_question",
        title: "Our team has a question for you",
        body: question.slice(0, 500),
        href: "/app/program",
      })
      if (told.error) throw told.error
    },
    async answer(enrolmentId, questionId, answer) {
      const { data, error } = await questions()
        .update({ answer, answered_at: new Date().toISOString() })
        .eq("id", questionId)
        .eq("enrolment_id", enrolmentId)
        .is("answered_at", null)
        .select("id")
      if (error) throw error
      return data.length > 0
    },
    async takeBack(enrolmentId, questionId) {
      const { data, error } = await questions()
        .delete()
        .eq("id", questionId)
        .eq("enrolment_id", enrolmentId)
        .is("answered_at", null)
        .select("id")
      if (error) throw error
      return data.length > 0
    },
    async fileUrl(path, seconds) {
      const { data } = await files().createSignedUrl(path, seconds)
      return data?.signedUrl ?? null
    },
    async removeFile(path) {
      const { error } = await files().remove([path])
      if (error) throw error
    },
    async exportFor(userId) {
      const { data, error } = await db
        .from("intakes")
        .select(`${COLUMNS}, questions:intake_questions (${QUESTION})`)
        .eq("user_id", userId)
      if (error) throw error
      return data as unknown as (IntakeRow & { questions: QuestionRow[] })[]
    },
  }
}

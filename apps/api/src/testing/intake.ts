/**
 * In-memory intake forms for API tests, with the rules the routes rely on in
 * supabase/migrations/*_intakes.sql: the clock stops while a question is open or
 * the form is given back. Its dates are tested in
 * supabase/tests/database/intakes.test.sql. Never imported by app code.
 */
import type {
  CurrentCv,
  IntakeRow,
  IntakeStore,
  NewConsent,
  QuestionRow,
} from "../modules/intake/store.js"
import type { CustomerRow } from "../modules/customers/store.js"

export function memoryIntakes(
  customers: () => (CustomerRow & { user_id: string | null })[] = () => [],
  cvs = new Map<string, CurrentCv>()
) {
  const forms = new Map<string, IntakeRow>()
  const questions: (QuestionRow & { enrolment_id: string })[] = []
  const consents: (NewConsent & { user_id: string })[] = []
  const notified: string[] = []
  const removed: string[] = []
  let n = 0
  const now = () => new Date(Date.UTC(2027, 0, 2, 0, 0, n++)).toISOString()

  function clock(row: IntakeRow) {
    if (!row.started_at) return
    const waiting =
      row.status === "draft" ||
      questions.some((q) => q.enrolment_id === row.enrolment_id && !q.answered_at)
    row.paused_at = waiting ? (row.paused_at ?? now()) : null
  }
  const open = (id: string, question: string) =>
    questions.find((q) => q.enrolment_id === id && q.id === question && !q.answered_at)

  const store: IntakeStore = {
    async place(userId, programmeId) {
      const found = customers().find(
        (c) => c.user_id === userId && c.programme_id === programmeId && c.status === "joined"
      )
      return found ? { enrolment_id: found.id, name: found.name, phone: found.phone } : null
    },
    get: async (id) => structuredClone(forms.get(id)) ?? null,
    async start(row, given) {
      if (forms.has(row.enrolment_id)) return
      forms.set(row.enrolment_id, {
        ...{ status: "draft", linkedin_path: null, linkedin_name: null, linkedin_data: null },
        ...{ read_from: null, cv_data: null, consented_at: now(), submitted_at: null },
        ...{ started_at: null, due_at: null, paused_at: null, updated_at: now() },
        ...row,
      })
      consents.push(...given.map((c) => ({ ...c, user_id: row.user_id })))
    },
    async edit(id, change, documents = {}) {
      const row = forms.get(id)
      if (row?.status !== "draft") return null
      Object.assign(row, { answers: change(row.answers), ...documents, updated_at: now() })
      return structuredClone(row)
    },
    async submit({ enrolment_id, updated_at }, cv, days) {
      const row = forms.get(enrolment_id)
      if (row?.status !== "draft" || row.updated_at !== updated_at) return false
      const at = now()
      Object.assign(row, { status: "submitted", submitted_at: at, cv_data: cv.data })
      if (!row.started_at) {
        row.started_at = at
        row.due_at = new Date(Date.parse(at) + days * 86_400_000).toISOString()
      }
      clock(row)
      return true
    },
    async reopen(id) {
      const row = forms.get(id)
      if (row?.status !== "submitted") return false
      row.status = "draft"
      clock(row)
      notified.push(row.user_id)
      return true
    },
    async setMayContact({ enrolment_id, user_id }, consent) {
      forms.get(enrolment_id)!.may_contact = consent.granted
      consents.push({ ...consent, user_id })
    },
    currentCv: async (userId) => cvs.get(userId) ?? null,
    profile: async () => ({ phone: null, city: "Pune, India", roles: ["Backend Engineer"] }),
    questions: async (id) => questions.filter((q) => q.enrolment_id === id),
    async ask(row, question) {
      const id = `00000000-0000-4000-b000-${String(++n).padStart(12, "0")}`
      questions.push({
        ...{ id, enrolment_id: row.enrolment_id, question, asked_at: now() },
        ...{ answer: null, answered_at: null },
      })
      clock(forms.get(row.enrolment_id)!)
      notified.push(row.user_id)
    },
    async answer(id, question, answer) {
      const found = open(id, question)
      if (!found) return false
      Object.assign(found, { answer, answered_at: now() })
      clock(forms.get(id)!)
      return true
    },
    async takeBack(id, question) {
      const found = open(id, question)
      if (!found) return false
      questions.splice(questions.indexOf(found), 1)
      clock(forms.get(id)!)
      return true
    },
    fileUrl: async (path) => `https://storage.test/${path}?token=x`,
    async removeFile(path) {
      removed.push(path)
    },
    exportFor: async (userId) =>
      [...forms.values()]
        .filter((f) => f.user_id === userId)
        .map((f) => ({
          ...f,
          questions: questions.filter((q) => q.enrolment_id === f.enrolment_id),
        })),
  }
  return { store, forms, questions, consents, notified, removed }
}

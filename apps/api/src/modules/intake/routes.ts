import { randomUUID } from "node:crypto"

import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import { CvData, MAX_CV_BYTES } from "../../shared/cv.js"
import {
  applyChanges,
  applyReading,
  DELIVERY_DAYS,
  INTAKE_CONSENT_VERSION,
  IntakeChanges,
  newAnswers,
  type IntakeReading,
} from "../../shared/intake.js"
import { AiError, AiUsage, type AiClient } from "../ai/client.js"
import { isOwnUploadPath } from "../cvs/routes.js"
import type { CurrentCv, IntakeRow, IntakeStore, Place } from "./store.js"
import { documentsOf, Intake, missing, MissingItem, toIntake } from "./view.js"

const ErrorResponse = z.object({ error: z.string() })
const unavailable = { error: "database_not_configured" }
const PDF = "application/pdf"
/** How long the AI service's download link to the file stays valid. */
const LINK_SECONDS = 300

/** What services/ai returns for a CV or a LinkedIn profile, which is laid out like one. */
const Parsed = z.object({ is_cv: z.boolean(), cv: CvData, usage: AiUsage })
/** What services/ai returns for intake_read (lynx_ai/intake.py). */
const Read = z.object({
  jobs: z.array(
    z.object({
      ...{ title: z.string(), company: z.string(), location: z.string() },
      ...{ start: z.string(), end: z.string() },
      ...{ scope: z.string(), team: z.string(), tools: z.string(), results: z.string() },
    })
  ),
  questions: z.array(z.object({ question: z.string(), why: z.string() })),
  usage: AiUsage,
})

/** The CV and LinkedIn profile without the name and contact details (AI-06). */
const withoutContact = (data: CvData): CvData => ({
  ...data,
  basics: { ...data.basics, name: null, email: null, phone: null, links: [] },
})

/** The form filled in without AI: the jobs as they are in the CV, and no questions. */
function readingFromCv(cv: CvData): IntakeReading {
  const cut = (text: string | null, max = 200) => (text ?? "").slice(0, max)
  return {
    jobs: cv.experience.slice(0, 10).map((job) => ({
      ...{ title: cut(job.title), company: cut(job.company), location: cut(job.location) },
      ...{ start: cut(job.start, 60), end: cut(job.end, 60) },
      ...{ scope: cut(job.highlights.join("\n"), 3000), team: "", tools: "", results: "" },
    })),
    questions: [],
  }
}

export type IntakeRoutesOptions = {
  requireUser: preHandlerHookHandler
  requireCandidate: preHandlerHookHandler
  intakeStore: IntakeStore | undefined
  aiClient: AiClient | undefined
}

/** The customer's side of the Core Program's intake form (chunk 9.3, ADR 0017). */
export const intakeRoutes: FastifyPluginAsyncZod<IntakeRoutesOptions> = async (
  app,
  { requireUser, requireCandidate, intakeStore: store, aiClient }
) => {
  const preHandler = [requireUser, requireCandidate]
  const doc = { tags: ["academy"], security: [{ bearer: [] }] }
  const params = z.object({ programme: z.string().max(40) })
  const url = "/me/programmes/:programme/intake"
  const errors = {
    403: ErrorResponse,
    404: ErrorResponse,
    409: ErrorResponse,
    422: ErrorResponse.extend({ missing: z.array(MissingItem).optional() }),
    429: ErrorResponse,
    502: ErrorResponse,
    503: ErrorResponse,
  }
  const answer = { 200: z.object({ intake: Intake }), ...errors }

  type Request = { user?: FastifyRequest["user"]; params: z.infer<typeof params> }

  /** The place of the signed-in customer, or an answer that there is none. */
  async function placeOr404(request: Request, reply: FastifyReply): Promise<Place | null> {
    const place = await store!.place(request.user!.id, request.params.programme)
    if (!place) void reply.code(404).send({ error: "not_joined" })
    return place
  }
  async function formOr404(request: Request, reply: FastifyReply): Promise<IntakeRow | null> {
    const place = await placeOr404(request, reply)
    if (!place) return null
    const row = await store!.get(place.enrolment_id)
    if (!row) void reply.code(404).send({ error: "not_started" })
    return row
  }
  async function show(row: IntakeRow, known?: CurrentCv | null) {
    const [cv, questions] = await Promise.all([
      known === undefined ? store!.currentCv(row.user_id) : known,
      store!.questions(row.enrolment_id),
    ])
    return { intake: toIntake(row, cv, questions) }
  }
  /** AI errors in the words the pages know. */
  function aiFailed(reply: FastifyReply, error: unknown) {
    if (!(error instanceof AiError)) throw error
    if (error.code === "capped") return reply.code(429).send({ error: "daily_limit" })
    if (error.code === "not_configured") return reply.code(503).send({ error: "ai_not_configured" })
    return reply.code(502).send({ error: "read_failed" })
  }

  app.get(
    url,
    {
      preHandler,
      schema: {
        ...doc,
        summary: "The signed-in customer's intake form; null until they start it",
        params,
        response: { 200: z.object({ intake: Intake.nullable() }), ...errors },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const place = await placeOr404(request, reply)
      if (!place) return reply
      const row = await store.get(place.enrolment_id)
      return row ? show(row) : { intake: null }
    }
  )

  app.post(
    url,
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Starts the form with the customer's consents (policy PRIV-03)",
        params,
        body: z.object({
          /** Without this there is no form. */
          processing: z.literal(true),
          mayContact: z.boolean(),
        }),
        response: answer,
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const place = await placeOr404(request, reply)
      if (!place) return reply
      const user = request.user!.id
      const [profile, cv] = await Promise.all([store.profile(user), store.currentCv(user)])
      const { mayContact } = request.body
      await store.start(
        {
          enrolment_id: place.enrolment_id,
          user_id: user,
          may_contact: mayContact,
          answers: newAnswers({
            name: place.name,
            phone: place.phone ?? profile?.phone,
            city: profile?.city ?? cv?.data.basics.location,
            linkedinUrl: cv?.data.basics.links.find((l) => /linkedin\.com\/in\//i.test(l.url))?.url,
            titles: profile?.roles,
          }),
        },
        [
          { kind: "programme_processing", granted: true, text_version: INTAKE_CONSENT_VERSION },
          { kind: "offers_contact", granted: mayContact, text_version: INTAKE_CONSENT_VERSION },
        ]
      )
      return show((await store.get(place.enrolment_id))!, cv)
    }
  )

  app.patch(
    url,
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Saves the parts of the form that changed, while the customer types",
        params,
        body: IntakeChanges,
        response: answer,
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const place = await placeOr404(request, reply)
      if (!place) return reply
      const row = await store.edit(place.enrolment_id, (a) => applyChanges(a, request.body))
      return row ? show(row) : reply.code(409).send({ error: "already_sent" })
    }
  )

  app.post(
    `${url}/linkedin`,
    {
      preHandler,
      schema: {
        ...doc,
        summary: "The PDF of their LinkedIn profile, which the browser has uploaded; Lynx reads it",
        params,
        body: z.object({
          path: z.string().max(255),
          fileName: z.string().trim().min(1).max(255),
          sizeBytes: z.number().int().positive().max(MAX_CV_BYTES),
        }),
        response: { ...answer, 400: ErrorResponse },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const { path, fileName } = request.body
      if (!isOwnUploadPath(path, request.user!.id, PDF)) {
        return reply.code(400).send({ error: "invalid_file" })
      }
      const before = await formOr404(request, reply)
      if (!before) return reply
      if (before.status !== "draft") return reply.code(409).send({ error: "already_sent" })
      if (!aiClient) return reply.code(503).send({ error: "ai_not_configured" })
      const fileUrl = await store.fileUrl(path, LINK_SECONDS)
      if (!fileUrl) return reply.code(400).send({ error: "file_not_found" })

      let read: z.infer<typeof Parsed>
      try {
        read = await aiClient.call(
          "cv_parse",
          "/v1/cv/parse",
          { file_url: fileUrl, media_type: PDF },
          request.user!.id,
          Parsed
        )
      } catch (error) {
        // Nobody would find the file again.
        await store.removeFile(path)
        return aiFailed(reply, error)
      }
      if (!read.is_cv) {
        await store.removeFile(path)
        return reply.code(422).send({ error: "not_a_profile" })
      }
      const address = read.cv.basics.links.find((l) => /linkedin\.com\/in\//i.test(l.url))?.url
      const row = await store.edit(
        before.enrolment_id,
        (a) =>
          a.about.linkedinUrl.trim() || !address
            ? a
            : { ...a, about: { ...a.about, linkedinUrl: address.slice(0, 300) } },
        { linkedin_path: path, linkedin_name: fileName, linkedin_data: read.cv }
      )
      if (!row) {
        await store.removeFile(path)
        return reply.code(409).send({ error: "already_sent" })
      }
      if (before.linkedin_path && before.linkedin_path !== path) {
        await store.removeFile(before.linkedin_path)
      }
      return show(row)
    }
  )

  app.post(
    `${url}/read`,
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Lynx reads the CV, the LinkedIn profile and the job postings into the form",
        params,
        body: z.object({
          /** When Lynx can't: only the jobs, as they are in the CV. */
          withoutLynx: z.boolean().default(false),
        }),
        response: answer,
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const row = await formOr404(request, reply)
      if (!row) return reply
      if (row.status !== "draft") return reply.code(409).send({ error: "already_sent" })
      const cv = await store.currentCv(row.user_id)
      if (!cv || !row.linkedin_data) return reply.code(422).send({ error: "documents_missing" })
      if (row.read_from === documentsOf(row, cv)) return show(row, cv)

      let reading: IntakeReading = readingFromCv(cv.data)
      if (!request.body.withoutLynx) {
        if (!aiClient) return reply.code(503).send({ error: "ai_not_configured" })
        const targets = row.answers.targets.filter((t) => t.title.trim() && t.posting.trim())
        if (!targets.length) return reply.code(422).send({ error: "targets_missing" })
        try {
          reading = await aiClient.call(
            "intake_read",
            "/v1/intake/read",
            {
              cv: withoutContact(cv.data),
              linkedin: withoutContact(row.linkedin_data),
              targets: targets.map(({ title, posting }) => ({ title, posting })),
            },
            row.user_id,
            Read
          )
        } catch (error) {
          return aiFailed(reply, error)
        }
      }
      const { jobs, questions } = reading
      const filled = await store.edit(
        row.enrolment_id,
        (a) => applyReading(a, { jobs, questions }, randomUUID),
        { read_from: documentsOf(row, cv) }
      )
      return filled ? show(filled, cv) : reply.code(409).send({ error: "already_sent" })
    }
  )

  app.post(
    `${url}/submit`,
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Sends the complete form: the 14 days start",
        params,
        response: answer,
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const row = await formOr404(request, reply)
      if (!row) return reply
      if (row.status !== "draft") return reply.code(409).send({ error: "already_sent" })
      const cv = await store.currentCv(row.user_id)
      const open = missing(row, cv)
      if (!cv || open.length) {
        return reply.code(422).send({ error: "incomplete", missing: open })
      }
      if (!(await store.submit(row, cv, DELIVERY_DAYS))) {
        return reply.code(409).send({ error: "changed_meanwhile" })
      }
      return show((await store.get(row.enrolment_id))!, cv)
    }
  )

  app.put(
    `${url}/may-contact`,
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Whether we may write to them about other services",
        params,
        body: z.object({ mayContact: z.boolean() }),
        response: answer,
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const row = await formOr404(request, reply)
      if (!row) return reply
      const { mayContact } = request.body
      if (mayContact !== row.may_contact) {
        await store.setMayContact(row, {
          kind: "offers_contact",
          granted: mayContact,
          text_version: INTAKE_CONSENT_VERSION,
        })
      }
      return show({ ...row, may_contact: mayContact })
    }
  )

  app.post(
    `${url}/questions/:question`,
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Answers a question of the team; with the last answer the clock goes on",
        params: params.extend({ question: z.uuid() }),
        body: z.object({ answer: z.string().trim().min(1).max(3000) }),
        response: answer,
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const row = await formOr404(request, reply)
      if (!row) return reply
      const { question } = request.params
      if (!(await store.answer(row.enrolment_id, question, request.body.answer))) {
        return reply.code(409).send({ error: "question_closed" })
      }
      return show((await store.get(row.enrolment_id))!)
    }
  )
}

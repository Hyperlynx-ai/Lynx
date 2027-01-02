import type { FastifyReply, preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import { CvData } from "../../shared/cv.js"
import type { CustomerStore } from "../customers/store.js"
import type { IntakeRow, IntakeStore } from "./store.js"
import { Intake, toIntake } from "./view.js"

const ErrorResponse = z.object({ error: z.string() })
const unavailable = { error: "database_not_configured" }
/** Long enough to open the file from the page. */
const LINK_SECONDS = 600

type Options = {
  requireUser: preHandlerHookHandler
  requireAdmin: preHandlerHookHandler
  intakeStore: IntakeStore | undefined
  customerStore: CustomerStore | undefined
}

/** The team's side of the intake form: read it, ask, give it back (chunk 9.3). */
export const adminIntakeRoutes: FastifyPluginAsyncZod<Options> = async (
  app,
  { requireUser, requireAdmin, intakeStore: store, customerStore }
) => {
  const preHandler = [requireUser, requireAdmin]
  const doc = { tags: ["admin"], security: [{ bearer: [] }] }
  const Id = z.object({ id: z.uuid() })
  const errors = { 403: ErrorResponse, 404: ErrorResponse, 409: ErrorResponse, 503: ErrorResponse }
  const ok = { 200: z.object({ ok: z.literal(true) }), ...errors }

  async function rowOr404(
    request: { params: { id: string } },
    reply: FastifyReply
  ): Promise<IntakeRow | null> {
    const row = await store!.get(request.params.id)
    if (!row) void reply.code(404).send({ error: "not_found" })
    return row
  }

  app.get(
    "/admin/customers/:id/intake",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "One customer and their intake form; null until they start it",
        params: Id,
        response: {
          200: z.object({
            customer: z.object({
              name: z.string().nullable(),
              email: z.string().nullable(),
              phone: z.string().nullable(),
              joinedAt: z.string().nullable(),
            }),
            intake: Intake.nullable(),
            /** The CV as it was sent with the form, or as it is now. */
            cv: CvData.nullable(),
            /** The profile PDF, for a few minutes. */
            linkedinUrl: z.string().nullable(),
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      if (!store || !customerStore) return reply.code(503).send(unavailable)
      const [customer, row] = await Promise.all([
        customerStore.customer(request.params.id),
        store.get(request.params.id),
      ])
      if (!customer) return reply.code(404).send({ error: "not_found" })
      const [cv, questions, linkedinUrl] = row
        ? await Promise.all([
            store.currentCv(row.user_id),
            store.questions(row.enrolment_id),
            row.linkedin_path ? store.fileUrl(row.linkedin_path, LINK_SECONDS) : null,
          ])
        : [null, [], null]
      return {
        customer: {
          name: customer.name,
          email: customer.email,
          phone: customer.phone,
          joinedAt: customer.joined_at,
        },
        intake: row && toIntake(row, cv, questions),
        cv: row?.cv_data ?? cv?.data ?? null,
        linkedinUrl,
      }
    }
  )

  app.post(
    "/admin/customers/:id/questions",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Asks the customer something; the clock stops until they answer",
        params: Id,
        body: z.object({ question: z.string().trim().min(3).max(1000) }),
        response: ok,
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const row = await rowOr404(request, reply)
      if (!row) return reply
      // While it is a draft, the customer is still writing.
      if (row.status !== "submitted") return reply.code(409).send({ error: "form_not_sent" })
      await store.ask(row, request.body.question, request.user!.id)
      return { ok: true as const }
    }
  )

  app.delete(
    "/admin/customers/:id/questions/:question",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Takes an unanswered question back",
        params: Id.extend({ question: z.uuid() }),
        response: ok,
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const { id, question } = request.params
      if (!(await store.takeBack(id, question))) {
        return reply.code(409).send({ error: "question_closed" })
      }
      return { ok: true as const }
    }
  )

  app.post(
    "/admin/customers/:id/reopen",
    {
      preHandler,
      schema: {
        ...doc,
        summary:
          "Gives the form back to the customer to change; the clock stops until they send it",
        params: Id,
        response: ok,
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      if (!(await store.reopen(request.params.id))) {
        return reply.code(409).send({ error: "form_not_sent" })
      }
      return { ok: true as const }
    }
  )
}

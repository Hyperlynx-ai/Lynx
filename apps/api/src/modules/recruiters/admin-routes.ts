import type { preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import { CompanyStatus } from "../../shared/recruiter.js"
import { Company, toCompany } from "./routes.js"
import type { QueueRow, RecruiterStore } from "./store.js"

const ErrorResponse = z.object({ error: z.string() })

const QueueCompany = Company.extend({
  members: z.number(),
  /** The recruiter who created the company, and how they signed up. */
  createdBy: z
    .object({
      name: z.string().nullable(),
      email: z.string().nullable(),
      /** "google" or "email" (from Supabase Auth). */
      provider: z.string().nullable(),
    })
    .nullable(),
})

type AdminRecruiterRoutesOptions = {
  requireUser: preHandlerHookHandler
  requireAdmin: preHandlerHookHandler
  recruiterStore: RecruiterStore | undefined
}

/** The Hyperlynx team's approval queue for recruiter companies (chunk 4.1). */
export const adminRecruiterRoutes: FastifyPluginAsyncZod<AdminRecruiterRoutesOptions> = async (
  app,
  { requireUser, requireAdmin, recruiterStore: store }
) => {
  const preHandler = [requireUser, requireAdmin]
  const doc = { tags: ["admin"], security: [{ bearer: [] }] }
  const unavailable = { error: "database_not_configured" }

  const toQueueCompany = (s: RecruiterStore, row: QueueRow): z.infer<typeof QueueCompany> => ({
    ...toCompany(row, s.logoUrl),
    members: row.members,
    createdBy: row.creator
      ? { name: row.creator.full_name, email: row.creator.email, provider: row.creator.provider }
      : null,
  })

  app.get(
    "/admin/recruiters",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Recruiter companies by status (pending first, oldest first)",
        querystring: z.object({ status: CompanyStatus.default("pending") }),
        response: {
          200: z.object({
            companies: z.array(QueueCompany),
            counts: z.object({ pending: z.number(), approved: z.number(), rejected: z.number() }),
          }),
          403: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const [rows, counts] = await Promise.all([
        store.queue(request.query.status),
        store.statusCounts(),
      ])
      return { companies: rows.map((r) => toQueueCompany(store, r)), counts }
    }
  )

  app.post(
    "/admin/recruiters/:companyId/review",
    {
      preHandler,
      config: { sendsEmail: true },
      schema: {
        ...doc,
        summary: "Approve a company (it becomes affiliated) or reject it with a note",
        params: z.object({ companyId: z.uuid() }),
        body: z.object({
          decision: z.enum(["approve", "reject"]),
          note: z.string().trim().max(500).nullable().default(null),
        }),
        response: {
          200: z.object({ company: Company }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const { decision, note } = request.body
      const row = await store.review(
        request.params.companyId,
        decision,
        note || null,
        request.user!.id
      )
      if (!row) return reply.code(404).send({ error: "not_found" })
      return { company: toCompany(row, store.logoUrl) }
    }
  )
}

import type { preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import { cronAllowed } from "../../lib/cron.js"
import { SourceSlug } from "../../shared/customers.js"
import { readCustomerLink } from "./links.js"
import { readAllSheets } from "./service.js"
import type { SheetsReader } from "./sheets.js"
import type { CustomerStore } from "./store.js"

const ErrorResponse = z.object({ error: z.string() })
const Token = z.object({ token: z.string().min(1).max(200) })
const unavailable = { error: "database_not_configured" }

const Membership = z.object({
  id: z.string(),
  name: z.string(),
  country: z.string(),
  joinedAt: z.string(),
})

export type CustomerRoutesOptions = {
  requireUser: preHandlerHookHandler
  requireCandidate: preHandlerHookHandler
  customerStore: CustomerStore | undefined
  sheets: SheetsReader | undefined
  /** Signs personal links (EMAIL_LINK_SECRET). */
  linkSecret: string | undefined
  cronSecret: string | undefined
}

/** Personal links, channels' short links, and the hourly reading of sheets. */
export const customerRoutes: FastifyPluginAsyncZod<CustomerRoutesOptions> = async (
  app,
  { requireUser, requireCandidate, customerStore: store, sheets, linkSecret, cronSecret }
) => {
  const doc = { tags: ["academy"] }
  const signedIn = { ...doc, security: [{ bearer: [] }] }

  app.post(
    "/customers/link",
    {
      schema: {
        ...doc,
        summary: "What a personal link opens, for the page it leads to (no login)",
        body: Token,
        response: {
          200: z.object({
            state: z.enum(["open", "used", "ended", "invalid"]),
            programme: z.string().nullable(),
            firstName: z.string().nullable(),
          }),
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const link = linkSecret ? readCustomerLink(linkSecret, request.body.token) : null
      const place = link && (await store.customer(link.id))
      if (!place || place.link_version !== link.version) {
        return { state: "invalid" as const, programme: null, firstName: null }
      }
      const programme = (await store.programmes()).find((p) => p.id === place.programme_id)
      const state = ({ open: "open", joined: "used", cancelled: "ended" } as const)[place.status]
      return {
        state,
        programme: programme?.name ?? null,
        // Only the first name: a link can be forwarded.
        firstName: state === "open" ? (place.name?.split(" ")[0] ?? null) : null,
      }
    }
  )

  app.get(
    "/me/programmes",
    {
      preHandler: [requireUser, requireCandidate],
      schema: {
        ...signedIn,
        summary: "The programmes the signed-in candidate has joined",
        response: {
          200: z.object({ programmes: z.array(Membership) }),
          403: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const rows = await store.memberships(request.user!.id)
      return {
        programmes: rows.map((r) => ({
          id: r.programme_id,
          name: r.name,
          country: r.country,
          joinedAt: r.joined_at,
        })),
      }
    }
  )

  app.post(
    "/me/programmes",
    {
      preHandler: [requireUser, requireCandidate],
      schema: {
        ...signedIn,
        summary: "Joins a programme with a personal link, whichever address the account has",
        body: Token,
        response: {
          200: z.object({ joined: z.literal(true) }),
          403: ErrorResponse,
          409: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const link = linkSecret ? readCustomerLink(linkSecret, request.body.token) : null
      const result = link ? await store.join(link.id, link.version, request.user!.id) : "invalid"
      if (result !== "joined") return reply.code(409).send({ error: `link_${result}` })
      return { joined: true as const }
    }
  )

  app.post(
    "/go/:slug",
    {
      schema: {
        ...doc,
        summary: "Counts a visit through a channel's short link (no login)",
        params: z.object({ slug: SourceSlug }),
        response: { 200: z.object({ found: z.boolean() }), 503: ErrorResponse },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      return { found: await store.visit(request.params.slug) }
    }
  )

  app.post(
    "/me/source",
    {
      preHandler: [requireUser, requireCandidate],
      schema: {
        ...signedIn,
        summary: "Keeps the channel the account came through; the first one stays",
        body: z.object({ slug: SourceSlug }),
        response: {
          200: z.object({ ok: z.literal(true) }),
          403: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      await store.cameFrom(request.user!.id, request.body.slug)
      return { ok: true as const }
    }
  )

  app.post(
    "/cron/customers",
    {
      schema: {
        tags: ["jobs"],
        summary: "Every hour (GitHub Actions): reads the partners' Google Sheets",
        response: {
          200: z.object({
            /** False until the service account's key is set: nothing was read. */
            configured: z.boolean(),
            lists: z.number(),
            failed: z.number(),
            added: z.number(),
            problems: z.number(),
          }),
          401: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!cronSecret || !store) return reply.code(503).send({ error: "cron_not_configured" })
      if (!cronAllowed(request, cronSecret)) return reply.code(401).send({ error: "unauthorized" })
      if (!sheets) return { configured: false, lists: 0, failed: 0, added: 0, problems: 0 }
      return { configured: true, ...(await readAllSheets(store, sheets, request.log)) }
    }
  )
}

import type { preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import {
  CvDraft,
  LinkedinDoc,
  ResultCheck,
  ResultKind,
  ResultState,
  RoadmapDoc,
} from "../../shared/results.js"
import type { IntakeStore } from "../intake/store.js"
import type { ResultStore, StateRow, VersionSummary } from "./store.js"

const ErrorResponse = z.object({ error: z.string() })
const unavailable = { error: "database_not_configured" }

/** One of the five, as it is called in an address. */
const Item = z.enum(["cv-1", "cv-2", "cv-3", "linkedin", "roadmap"])
type Item = z.infer<typeof Item>
const itemOf = (row: Pick<StateRow, "kind" | "target">) =>
  (row.kind === "cv" ? `cv-${row.target}` : row.kind) as Item

const Result = z.object({
  item: Item,
  kind: ResultKind,
  /** The job it is for: the posting of a CV, or the title marked as the main one. */
  role: z.string(),
  state: ResultState,
  /** The newest draft; null until there is one. */
  draft: z
    .object({ version: z.number(), openChecks: z.number(), writtenAt: z.string() })
    .nullable(),
})

type Options = {
  requireUser: preHandlerHookHandler
  requireAdmin: preHandlerHookHandler
  resultStore: ResultStore | undefined
  intakeStore: IntakeStore | undefined
}

/**
 * The team's view of a customer's drafts (chunk 9.4). Customers have no route to
 * them: nothing is released before two people approved it (9.5).
 */
export const adminResultRoutes: FastifyPluginAsyncZod<Options> = async (
  app,
  { requireUser, requireAdmin, resultStore: store, intakeStore }
) => {
  const preHandler = [requireUser, requireAdmin]
  const doc = { tags: ["admin"], security: [{ bearer: [] }] }
  const Customer = z.object({ id: z.uuid() })
  const errors = { 403: ErrorResponse, 404: ErrorResponse, 409: ErrorResponse, 503: ErrorResponse }

  /** The five with their names; none when there is no form. */
  async function resultsOf(customer: string) {
    const [form, states] = await Promise.all([intakeStore!.get(customer), store!.states(customer)])
    if (!form) return []
    const { targets, mainTarget } = form.answers
    const summaries = await store!.summaries(states.flatMap((s) => s.version_id ?? []))
    const order = Item.options
    return states
      .map((row) => ({
        row,
        result: {
          item: itemOf(row),
          kind: row.kind,
          role: (targets[row.kind === "cv" ? row.target - 1 : mainTarget]?.title ?? "").trim(),
          state: row.state,
          draft: toDraft(summaries.find((s) => s.id === row.version_id)),
        },
      }))
      .sort((a, b) => order.indexOf(a.result.item) - order.indexOf(b.result.item))
  }
  const toDraft = (summary: VersionSummary | undefined) =>
    summary
      ? {
          version: summary.version,
          openChecks: summary.open_checks,
          writtenAt: summary.created_at,
        }
      : null

  app.get(
    "/admin/customers/:id/results",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Where a customer's three CVs, LinkedIn document and roadmap stand",
        params: Customer,
        response: { 200: z.object({ results: z.array(Result) }), ...errors },
      },
    },
    async (request, reply) => {
      if (!store || !intakeStore) return reply.code(503).send(unavailable)
      return { results: (await resultsOf(request.params.id)).map(({ result }) => result) }
    }
  )

  app.get(
    "/admin/customers/:id/results/:item",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "The newest draft of one of them, and where each sentence comes from",
        params: Customer.extend({ item: Item }),
        response: {
          200: z.object({
            result: Result,
            /** At most one of the three is there, as the kind says. */
            cv: CvDraft.nullable(),
            linkedin: LinkedinDoc.nullable(),
            roadmap: RoadmapDoc.nullable(),
            checks: z.array(ResultCheck),
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      if (!store || !intakeStore) return reply.code(503).send(unavailable)
      const { id, item } = request.params
      const found = (await resultsOf(id)).find(({ result }) => result.item === item)
      if (!found) return reply.code(404).send({ error: "not_found" })
      const version = found.row.version_id ? await store.version(found.row.version_id) : null
      const { kind } = found.result
      return {
        result: found.result,
        cv: version && kind === "cv" ? CvDraft.parse(version.data) : null,
        linkedin: version && kind === "linkedin" ? LinkedinDoc.parse(version.data) : null,
        roadmap: version && kind === "roadmap" ? RoadmapDoc.parse(version.data) : null,
        checks: version?.checks ?? [],
      }
    }
  )

  app.post(
    "/admin/customers/:id/results/:item/again",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Asks Lynx for a new draft; it is written on the next nightly run",
        params: Customer.extend({ item: Item }),
        response: { 200: z.object({ ok: z.literal(true) }), ...errors },
      },
    },
    async (request, reply) => {
      if (!store || !intakeStore) return reply.code(503).send(unavailable)
      const { id, item } = request.params
      const [kind, target] = item.split("-") as [ResultKind, string | undefined]
      if (!(await store.again(id, kind, Number(target ?? 0)))) {
        return reply.code(409).send({ error: "draft_not_ready" })
      }
      return { ok: true as const }
    }
  )
}

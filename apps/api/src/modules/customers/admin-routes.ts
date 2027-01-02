import type { preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import {
  CustomerStatus,
  ImportCounts,
  ListCell,
  ListColumns,
  ListKind,
  MAX_LIST_ROWS,
  sheetIdFrom,
  SourceKind,
  SourceSlug,
} from "../../shared/customers.js"
import { expectedDelivery, IntakeStage, stageOf } from "../../shared/intake.js"
import type { IntakeStore } from "../intake/store.js"
import { signCustomerLink } from "./links.js"
import { readPhone, readRows } from "./rows.js"
import { readSheetList } from "./service.js"
import { SheetError, type SheetsReader } from "./sheets.js"
import { CustomerError, type CustomerRow, type CustomerStore } from "./store.js"

const ErrorResponse = z.object({ error: z.string() })
const unavailable = { error: "database_not_configured" }
const PAGE_SIZE = 50
/** Enough to work through; the rest follows as rows are dealt with. */
const ATTENTION = 100

const Customer = z.object({
  id: z.string(),
  programmeId: z.string(),
  sourceId: z.string(),
  status: CustomerStatus,
  /** Null once the person's details were removed. */
  email: z.string().nullable(),
  name: z.string().nullable(),
  phone: z.string().nullable(),
  paymentRef: z.string().nullable(),
  paidAt: z.string().nullable(),
  note: z.string().nullable(),
  /** The personal link, while it can still be used. */
  link: z.string().nullable(),
  linkSharedAt: z.string().nullable(),
  joinedAt: z.string().nullable(),
  addedAt: z.string(),
  /** Their form, from the moment they start it. */
  intake: z
    .object({
      stage: IntakeStage,
      /** As it stands today; null until the form is sent. */
      deliveryAt: z.string().nullable(),
    })
    .nullable(),
})

const Source = z.object({
  id: z.string(),
  kind: SourceKind,
  name: z.string(),
  /** A channel's short link. */
  link: z.string().nullable(),
  isActive: z.boolean(),
  customers: z.object({ open: z.number(), joined: z.number(), cancelled: z.number() }),
  visits: z.number(),
  accounts: z.number(),
})

const List = z.object({
  id: z.string(),
  sourceId: z.string(),
  programmeId: z.string(),
  kind: ListKind,
  name: z.string(),
  tab: z.string().nullable(),
  url: z.string().nullable(),
  columns: ListColumns,
  isActive: z.boolean(),
  lastReadAt: z.string().nullable(),
  /** Null: the last reading worked. */
  lastError: z.string().nullable(),
})

const Attention = z.object({
  listId: z.string(),
  key: z.string(),
  line: z.number(),
  kind: z.enum(["problem", "duplicate", "missing", "note"]),
  problems: z.array(z.string()),
  name: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  paymentRef: z.string().nullable(),
  /** Whose place the row repeats. */
  sameAs: z.string().nullable(),
})

/** What was decided (or, with dryRun, what would be). */
const Imported = z.object({ counts: ImportCounts })
const Id = z.object({ id: z.uuid() })
const Name = z.string().trim().min(2).max(80)
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .default(null)
    .transform((v) => v || null)

type AdminCustomerRoutesOptions = {
  requireUser: preHandlerHookHandler
  requireAdmin: preHandlerHookHandler
  customerStore: CustomerStore | undefined
  intakeStore: IntakeStore | undefined
  sheets: SheetsReader | undefined
  linkSecret: string | undefined
  webUrl: string
}

/** The Hyperlynx team's customers, partner lists and sources (chunk 9.2). */
export const adminCustomerRoutes: FastifyPluginAsyncZod<AdminCustomerRoutesOptions> = async (
  app,
  { requireUser, requireAdmin, customerStore: store, intakeStore, sheets, linkSecret, webUrl }
) => {
  const preHandler = [requireUser, requireAdmin]
  const doc = { tags: ["admin"], security: [{ bearer: [] }] }
  const errors = {
    400: ErrorResponse,
    403: ErrorResponse,
    404: ErrorResponse,
    409: ErrorResponse,
    502: ErrorResponse,
    503: ErrorResponse,
  }

  // Something exists already, or Google said no: both have a code the page explains.
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof CustomerError) return reply.code(409).send({ error: error.code })
    if (error instanceof SheetError) return reply.code(502).send({ error: error.code })
    throw error
  })

  const linkFor = (row: CustomerRow) =>
    linkSecret && row.status === "open"
      ? `${webUrl}/join/${signCustomerLink(linkSecret, row.id, row.link_version)}`
      : null
  const toCustomer = (row: CustomerRow): z.infer<typeof Customer> => ({
    id: row.id,
    programmeId: row.programme_id,
    sourceId: row.source_id,
    status: row.status,
    name: row.name,
    email: row.email,
    phone: row.phone,
    paymentRef: row.payment_ref,
    paidAt: row.paid_at,
    note: row.note,
    link: linkFor(row),
    linkSharedAt: row.link_shared_at,
    joinedAt: row.joined_at,
    addedAt: row.created_at,
    intake: row.intake && {
      stage: stageOf({ status: row.intake.status, pausedAt: row.intake.paused_at }),
      deliveryAt:
        expectedDelivery({
          dueAt: row.intake.due_at,
          pausedAt: row.intake.paused_at,
        })?.toISOString() ?? null,
    },
  })

  app.get(
    "/admin/customers",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Customers, newest first, with their source, stage and personal link",
        querystring: z.object({
          status: CustomerStatus.optional(),
          source: z.uuid().optional(),
          q: z.string().trim().max(100).optional(),
          page: z.coerce.number().int().min(1).max(10_000).default(1),
        }),
        response: {
          200: z.object({
            customers: z.array(Customer),
            total: z.number(),
            pageSize: z.number(),
            counts: z.object({ open: z.number(), joined: z.number(), cancelled: z.number() }),
            /** False while EMAIL_LINK_SECRET is missing: there are no links then. */
            linksReady: z.boolean(),
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const { status, source, q, page } = request.query
      const [found, counts] = await Promise.all([
        store.customers({ status, sourceId: source, search: q }, (page - 1) * PAGE_SIZE, PAGE_SIZE),
        store.statusCounts(),
      ])
      return {
        customers: found.rows.map(toCustomer),
        total: found.total,
        pageSize: PAGE_SIZE,
        counts,
        linksReady: Boolean(linkSecret),
      }
    }
  )

  app.post(
    "/admin/customers",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Adds one customer by hand",
        body: z.object({
          programmeId: z.string().max(40),
          sourceId: z.uuid(),
          email: z.string().trim().toLowerCase().pipe(z.email().max(320)),
          name: optional(200),
          phone: optional(30),
          paymentRef: optional(100),
          note: optional(500),
        }),
        response: { 201: z.object({ customer: Customer }), ...errors },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const body = request.body
      const phone = readPhone(body.phone)
      if (body.phone && !phone) return reply.code(400).send({ error: "phone_unreadable" })
      const [programmes, sources] = await Promise.all([store.programmes(), store.sources()])
      if (
        !programmes.some((p) => p.id === body.programmeId && p.is_active) ||
        !sources.some((s) => s.id === body.sourceId)
      ) {
        return reply.code(404).send({ error: "not_found" })
      }
      const row = await store.createCustomer({
        programme_id: body.programmeId,
        source_id: body.sourceId,
        email: body.email,
        name: body.name,
        phone,
        payment_ref: body.paymentRef,
        note: body.note,
        created_by: request.user!.id,
      })
      return reply.code(201).send({ customer: toCustomer(row) })
    }
  )

  app.post(
    "/admin/customers/:id/:action",
    {
      preHandler,
      schema: {
        ...doc,
        summary:
          "Cancels a place or gives it back, replaces its link, or removes the person's details for good",
        params: Id.extend({ action: z.enum(["cancel", "restore", "new-link", "erase"]) }),
        response: { 200: z.object({ customer: Customer }), ...errors },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const { id, action } = request.params
      const row = await store.customer(id)
      // Erasing a customer deletes their form; the file it points to goes with it.
      const profile = action === "erase" ? (await intakeStore?.get(id))?.linkedin_path : null
      const done =
        row &&
        (await {
          cancel: () => store.cancel(id),
          restore: () => store.restore(id),
          "new-link": () => store.renewLink(row),
          erase: () => store.erase(id),
        }[action]())
      const after = done ? await store.customer(id) : null
      if (!after) return reply.code(404).send({ error: "not_found" })
      if (profile) await intakeStore!.removeFile(profile)
      return { customer: toCustomer(after) }
    }
  )

  app.post(
    "/admin/customers/links/shared",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Notes that these customers were given their link",
        body: z.object({ ids: z.array(z.uuid()).min(1).max(MAX_LIST_ROWS) }),
        response: { 200: z.object({ ok: z.literal(true) }), ...errors },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      await store.markShared(request.body.ids)
      return { ok: true as const }
    }
  )

  app.get(
    "/admin/customers/links",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Everyone who hasn't joined, with their link, for a file to send them from",
        querystring: z.object({ who: z.enum(["not-sent", "all"]).default("not-sent") }),
        response: {
          200: z.object({
            customers: z.array(
              Customer.pick({ id: true, name: true, email: true, phone: true, link: true })
            ),
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      if (!linkSecret) return reply.code(503).send({ error: "links_not_configured" })
      const rows = await store.waiting(request.query.who === "not-sent")
      return { customers: rows.map(toCustomer) }
    }
  )

  app.get(
    "/admin/customers/sources",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Where customers come from, with what each source brought, and the programmes",
        response: {
          200: z.object({
            sources: z.array(Source),
            programmes: z.array(z.object({ id: z.string(), name: z.string() })),
          }),
          ...errors,
        },
      },
    },
    async (_request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const [sources, programmes] = await Promise.all([store.sources(), store.programmes()])
      return {
        sources: sources.map((s) => ({
          id: s.id,
          kind: s.kind,
          name: s.name,
          link: s.slug ? `${webUrl}/go/${s.slug}` : null,
          isActive: s.is_active,
          customers: { open: s.open, joined: s.joined, cancelled: s.cancelled },
          visits: s.visits,
          accounts: s.accounts,
        })),
        programmes: programmes.filter((p) => p.is_active).map((p) => ({ id: p.id, name: p.name })),
      }
    }
  )

  app.post(
    "/admin/customers/sources",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Adds a partner company, or a channel with its short link",
        body: z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("partner"), name: Name }),
          z.object({ kind: z.literal("channel"), name: Name, slug: SourceSlug }),
        ]),
        response: { 201: z.object({ id: z.string() }), ...errors },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const body = request.body
      const id = await store.createSource({
        kind: body.kind,
        name: body.name,
        slug: body.kind === "channel" ? body.slug : null,
        created_by: request.user!.id,
      })
      return reply.code(201).send({ id })
    }
  )

  app.patch(
    "/admin/customers/sources/:id",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Retires a source or brings it back; its customers keep it",
        params: Id,
        body: z.object({ isActive: z.boolean() }),
        response: { 200: z.object({ ok: z.literal(true) }), ...errors },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const ok = await store.setSourceActive(request.params.id, request.body.isActive)
      return ok ? { ok: true as const } : reply.code(404).send({ error: "not_found" })
    }
  )

  app.get(
    "/admin/customers/lists",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Partners' lists, and the rows somebody should look at",
        response: {
          200: z.object({
            lists: z.array(List),
            attention: z.array(Attention),
            attentionTotal: z.number(),
            /** Partners share their sheet with this address; null: only open sheets can be read. */
            sheetsAccount: z.string().nullable(),
          }),
          ...errors,
        },
      },
    },
    async (_request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const [lists, attention] = await Promise.all([store.lists(), store.attention(ATTENTION)])
      return {
        lists: lists.map((l) => ({
          id: l.id,
          sourceId: l.source_id,
          programmeId: l.programme_id,
          kind: l.kind,
          name: l.name,
          tab: l.sheet_tab,
          url: l.sheet_id ? `https://docs.google.com/spreadsheets/d/${l.sheet_id}` : null,
          columns: l.columns,
          isActive: l.is_active,
          lastReadAt: l.last_read_at,
          lastError: l.last_status === "failed" ? (l.last_error ?? "read_failed") : null,
        })),
        attention: attention.rows.map((r) => ({
          listId: r.list_id,
          key: r.row_key,
          line: r.line,
          kind:
            r.status !== "added"
              ? r.status
              : r.missing_since
                ? ("missing" as const)
                : ("note" as const),
          problems: r.problems,
          name: r.details?.name ?? r.customer?.name ?? null,
          email: r.details?.email ?? r.customer?.email ?? null,
          phone: r.details?.phone ?? null,
          paymentRef: r.details?.paymentRef ?? null,
          sameAs: r.status === "duplicate" ? (r.customer?.email ?? null) : null,
        })),
        attentionTotal: attention.total,
        sheetsAccount: sheets?.account ?? null,
      }
    }
  )

  app.post(
    "/admin/customers/sheets/look",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "The tabs of a shared Google Sheet with their first rows, to match the columns",
        body: z.object({ url: z.string().max(500) }),
        response: {
          200: z.object({
            sheetId: z.string(),
            title: z.string(),
            tabs: z.array(z.object({ name: z.string(), rows: z.array(z.array(ListCell)) })),
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      if (!sheets) return reply.code(503).send({ error: "sheets_not_configured" })
      const sheetId = sheetIdFrom(request.body.url)
      if (!sheetId) return reply.code(400).send({ error: "not_a_sheet_link" })
      return { sheetId, ...(await sheets.look(sheetId)) }
    }
  )

  const NewList = z.object({
    programmeId: z.string().max(40),
    sourceId: z.uuid(),
    columns: ListColumns,
    /** Only counts what would happen. */
    dryRun: z.boolean(),
  })
  const known = async (s: CustomerStore, body: z.infer<typeof NewList>) => {
    const [programmes, sources] = await Promise.all([s.programmes(), s.sources()])
    return (
      programmes.some((p) => p.id === body.programmeId && p.is_active) &&
      sources.some((x) => x.id === body.sourceId && x.kind === "partner")
    )
  }

  app.post(
    "/admin/customers/sheets",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Adds a partner's Google Sheet and reads it; from then on it is read every hour",
        body: NewList.extend({
          sheetId: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/),
          tab: z.string().min(1).max(100),
          name: z.string().trim().min(2).max(120),
        }),
        response: { 200: Imported, ...errors },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      if (!sheets) return reply.code(503).send({ error: "sheets_not_configured" })
      const body = request.body
      if (!(await known(store, body))) return reply.code(404).send({ error: "not_found" })
      const rows = readRows(await sheets.read(body.sheetId, body.tab), body.columns)
      if (!rows) return reply.code(400).send({ error: "columns_changed" })
      const counts = await store.importRows(
        {
          source_id: body.sourceId,
          programme_id: body.programmeId,
          kind: "google_sheet",
          name: body.name,
          sheet_id: body.sheetId,
          sheet_tab: body.tab,
          columns: body.columns,
          created_by: request.user!.id,
        },
        rows,
        body.dryRun
      )
      return { counts }
    }
  )

  app.post(
    "/admin/customers/uploads",
    {
      preHandler,
      bodyLimit: 4 * 1024 * 1024,
      schema: {
        ...doc,
        summary: "Takes in the rows of a partner's Excel or CSV file (read in the browser)",
        body: NewList.extend({
          /** The header row first. */
          table: z
            .array(z.array(ListCell).max(100))
            .min(2)
            .max(MAX_LIST_ROWS + 1),
        }),
        response: { 200: Imported, ...errors },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const body = request.body
      if (!(await known(store, body))) return reply.code(404).send({ error: "not_found" })
      const rows = readRows(body.table, body.columns)
      if (!rows) return reply.code(400).send({ error: "columns_changed" })
      const counts = await store.importRows(
        {
          source_id: body.sourceId,
          programme_id: body.programmeId,
          kind: "upload",
          name: "Uploaded files",
          sheet_id: null,
          sheet_tab: null,
          columns: body.columns,
          created_by: request.user!.id,
        },
        rows,
        body.dryRun
      )
      return { counts }
    }
  )

  app.post(
    "/admin/customers/lists/:id/read",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Reads a partner's Google Sheet now",
        params: Id,
        response: { 200: Imported, ...errors },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      if (!sheets) return reply.code(503).send({ error: "sheets_not_configured" })
      const list = (await store.lists()).find((l) => l.id === request.params.id)
      if (list?.kind !== "google_sheet") return reply.code(404).send({ error: "not_found" })
      const result = await readSheetList(store, sheets, list, request.log)
      if ("error" in result) return reply.code(502).send({ error: result.error })
      return { counts: result.counts }
    }
  )

  app.patch(
    "/admin/customers/lists/:id",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Stops reading a sheet every hour, or starts again",
        params: Id,
        body: z.object({ isActive: z.boolean() }),
        response: { 200: z.object({ ok: z.literal(true) }), ...errors },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const ok = await store.setListActive(request.params.id, request.body.isActive)
      return ok ? { ok: true as const } : reply.code(404).send({ error: "not_found" })
    }
  )

  app.post(
    "/admin/customers/lists/:id/dismiss",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Hides a row that somebody has looked at, until something new is wrong with it",
        params: Id,
        body: z.object({ key: z.string().min(1).max(140) }),
        response: { 200: z.object({ ok: z.literal(true) }), ...errors },
      },
    },
    async (request, reply) => {
      if (!store) return reply.code(503).send(unavailable)
      const ok = await store.dismiss(request.params.id, request.body.key)
      return ok ? { ok: true as const } : reply.code(404).send({ error: "not_found" })
    }
  )
}

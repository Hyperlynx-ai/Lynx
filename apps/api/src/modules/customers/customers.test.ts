import { beforeAll, describe, expect, it, vi } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import type { ListCell } from "../../shared/customers.js"
import { INSTAGRAM, memoryCustomers, PARTNER } from "../../testing/customers.js"
import { CANDIDATE, fakeAdmin, OTHER, RECRUITER, testAuth } from "../../testing/helpers.js"
import { readCustomerLink, signCustomerLink } from "./links.js"
import { SheetError, type SheetsReader } from "./sheets.js"

const STAFF = "99999999-9999-4999-8999-999999999999"
const ROLES = {
  ...{ [CANDIDATE]: "candidate", [OTHER]: "candidate" },
  ...{ [RECRUITER]: "recruiter", [STAFF]: "admin" },
}
const SECRET = "l".repeat(32)
const CRON = "a-test-cron-secret-of-some-length"
const SHEET = "sheet-sheet-sheet-sheet"
const TABLE: ListCell[][] = [
  ["Payment ID", "Email", "Customer Name"],
  ["pay_1", "asha@example.test", "Asha Rao"],
  ["pay_2", "ben@example.test", "Ben Roy"],
  ["pay_3", "asha@example.test", "Asha Rao"],
  ["pay_4", null, "No Address"],
]
const COLUMNS = { email: "Email", name: "Customer Name", paymentRef: "Payment ID" }

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

async function setup({ secret = true, sheets = true } = {}) {
  const db = memoryCustomers()
  const reader: SheetsReader = {
    account: "reader@sample-project.iam.gserviceaccount.com",
    look: vi.fn(async () => ({ title: "Sample list", tabs: [{ name: "Payments", rows: TABLE }] })),
    read: vi.fn(async () => TABLE),
  }
  const app = await buildApp(
    readEnv({
      NODE_ENV: "test",
      AI_SERVICE_URL: "http://ai.test",
      WEB_URL: "https://web.hyperlynx.ai",
      CRON_SECRET: CRON,
      ...(secret ? { EMAIL_LINK_SECRET: SECRET } : {}),
    }),
    {
      verifyToken: auth.verifyToken,
      supabaseAdmin: fakeAdmin(ROLES),
      customerStore: db.store,
      ...(sheets ? { sheets: reader } : {}),
    }
  )
  const call = async (
    who: string | null,
    method: "GET" | "POST" | "PATCH",
    url: string,
    payload?: object
  ) => {
    const res = await app.inject({
      method,
      url,
      headers: who ? await auth.bearer(who) : {},
      ...(payload ? { payload } : {}),
    })
    return { status: res.statusCode, body: res.json() }
  }
  const upload = (dryRun: boolean) =>
    call(STAFF, "POST", "/admin/customers/uploads", {
      ...{ programmeId: "core-dubai", sourceId: PARTNER, columns: COLUMNS },
      ...{ table: TABLE, dryRun },
    })
  const addSheet = (dryRun = false) =>
    call(STAFF, "POST", "/admin/customers/sheets", {
      ...{ programmeId: "core-dubai", sourceId: PARTNER, columns: COLUMNS },
      ...{ sheetId: SHEET, tab: "Payments", name: "Sample list", dryRun },
    })
  return { app, db, reader, call, upload, addSheet }
}

describe("personal links", () => {
  it("carry the place, and nobody can change them", () => {
    const id = "cc000000-0000-4000-8000-000000000001"
    const token = signCustomerLink(SECRET, id, 2)
    expect(readCustomerLink(SECRET, token)).toEqual({ id, version: 2 })
    expect(readCustomerLink("m".repeat(32), token)).toBeNull()
    expect(readCustomerLink(SECRET, token.replace(".2.", ".3."))).toBeNull()
    for (const wrong of ["", "a.b.c", `${id}.2`, `${token}.x`, `${id}.0.x`]) {
      expect(readCustomerLink(SECRET, wrong)).toBeNull()
    }
  })

  it("open one place for the first account, whatever its address", async () => {
    const { call, upload } = await setup()
    await upload(false)
    const { body } = await call(STAFF, "GET", "/admin/customers?q=asha")
    const link: string = body.customers[0].link
    expect(link).toMatch(/^https:\/\/web\.hyperlynx\.ai\/join\//)
    const token = link.split("/join/")[1]!

    expect((await call(null, "POST", "/customers/link", { token })).body).toEqual({
      ...{ state: "open", programme: "Core Program: Dubai", firstName: "Asha" },
    })
    expect((await call(RECRUITER, "POST", "/me/programmes", { token })).status).toBe(403)
    expect((await call(CANDIDATE, "POST", "/me/programmes", { token })).status).toBe(200)
    expect((await call(CANDIDATE, "POST", "/me/programmes", { token })).status).toBe(200)
    expect((await call(OTHER, "POST", "/me/programmes", { token })).body).toEqual({
      error: "link_used",
    })
    // Who used it isn't told to somebody who only has the link.
    expect((await call(null, "POST", "/customers/link", { token })).body).toEqual({
      ...{ state: "used", programme: "Core Program: Dubai", firstName: null },
    })
    expect((await call(CANDIDATE, "GET", "/me/programmes")).body.programmes).toMatchObject([
      { id: "core-dubai", name: "Core Program: Dubai", country: "AE" },
    ])
    expect((await call(OTHER, "GET", "/me/programmes")).body.programmes).toEqual([])
  })

  it("stop working when the admin makes a new one or cancels the place", async () => {
    const { call, upload } = await setup()
    await upload(false)
    const first = (await call(STAFF, "GET", "/admin/customers")).body.customers[0]
    const act = (action: string) => call(STAFF, "POST", `/admin/customers/${first.id}/${action}`)
    const state = async (link: string) =>
      (await call(null, "POST", "/customers/link", { token: link.split("/join/")[1] })).body.state

    const renewed = (await act("new-link")).body.customer
    expect(await state(first.link)).toBe("invalid")
    expect(await state(renewed.link)).toBe("open")
    expect((await act("cancel")).body.customer).toMatchObject({ status: "cancelled", link: null })
    expect(await state(renewed.link)).toBe("ended")
    expect((await act("restore")).body.customer.status).toBe("open")
    expect((await act("erase")).body.customer).toMatchObject({ email: null, name: null })
    expect((await act("restore")).status).toBe(404)
  })

  it("aren't made without the secret that signs them", async () => {
    const { call, upload } = await setup({ secret: false })
    await upload(false)
    const { body } = await call(STAFF, "GET", "/admin/customers")
    expect(body).toMatchObject({ linksReady: false, customers: [{ link: null }, { link: null }] })
    expect((await call(STAFF, "GET", "/admin/customers/links")).status).toBe(503)
    expect((await call(CANDIDATE, "POST", "/me/programmes", { token: "x" })).status).toBe(409)
  })
})

describe("partners' lists", () => {
  it("show what would happen before anything is kept", async () => {
    const { db, upload } = await setup()
    const counts = { added: 2, updated: 0, unchanged: 0, duplicates: 1, problems: 1, missing: 0 }
    expect(await upload(true)).toEqual({ status: 200, body: { counts } })
    expect(db.customers).toEqual([])
    expect((await upload(false)).body).toEqual({ counts })
    expect(db.customers.map((c) => c.email)).toEqual(["asha@example.test", "ben@example.test"])
  })

  it("list the rows to look at until somebody has", async () => {
    const { call, upload } = await setup()
    await upload(false)
    const before = (await call(STAFF, "GET", "/admin/customers/lists")).body
    expect(before.attention).toMatchObject([
      { line: 5, kind: "problem", problems: ["email_missing"] },
    ])
    const [{ listId, key }] = before.attention
    await call(STAFF, "POST", `/admin/customers/lists/${listId}/dismiss`, { key })
    expect((await call(STAFF, "GET", "/admin/customers/lists")).body.attention).toEqual([])
  })

  it("come from a shared Google Sheet, every hour", async () => {
    const { app, call, addSheet, reader } = await setup()
    const url = `https://docs.google.com/spreadsheets/d/${SHEET}/edit#gid=0`
    expect((await call(STAFF, "POST", "/admin/customers/sheets/look", { url })).body).toMatchObject(
      {
        ...{ sheetId: SHEET, title: "Sample list", tabs: [{ name: "Payments" }] },
      }
    )
    expect((await addSheet()).body.counts.added).toBe(2)
    const read = (secret: string) =>
      app.inject({
        method: "POST",
        url: "/cron/customers",
        headers: { authorization: `Bearer ${secret}` },
      })
    expect((await read("wrong")).statusCode).toBe(401)
    // Counts only: the workflow's log is public.
    expect((await read(CRON)).json()).toEqual({
      ...{ configured: true, lists: 1, failed: 0, added: 0, problems: 4 },
    })

    vi.mocked(reader.read).mockRejectedValueOnce(new SheetError("not_shared"))
    expect((await read(CRON)).json()).toMatchObject({ lists: 1, failed: 1 })
    const [list] = (await call(STAFF, "GET", "/admin/customers/lists")).body.lists
    expect(list.lastError).toBe("not_shared")
    vi.mocked(reader.read).mockResolvedValueOnce([["Mail"]])
    expect(await call(STAFF, "POST", `/admin/customers/lists/${list.id}/read`)).toEqual({
      ...{ status: 502, body: { error: "columns_changed" } },
    })
    await call(STAFF, "PATCH", `/admin/customers/lists/${list.id}`, { isActive: false })
    expect((await read(CRON)).json()).toMatchObject({ lists: 0 })
  })

  it("only accept a link to a Google Sheet, and a partner as source", async () => {
    const { call, reader } = await setup()
    for (const url of [
      "https://example.test/d/1",
      `http://docs.google.com/spreadsheets/d/${SHEET}`,
    ]) {
      expect((await call(STAFF, "POST", "/admin/customers/sheets/look", { url })).status).toBe(400)
    }
    expect(reader.look).not.toHaveBeenCalled()
    const res = await call(STAFF, "POST", "/admin/customers/uploads", {
      ...{ programmeId: "core-dubai", sourceId: INSTAGRAM, columns: COLUMNS },
      ...{ table: TABLE, dryRun: true },
    })
    expect(res.status).toBe(404)
  })

  it("say so when Google isn't set up", async () => {
    const { call, addSheet, app } = await setup({ sheets: false })
    expect((await addSheet()).body).toEqual({ error: "sheets_not_configured" })
    expect((await call(STAFF, "GET", "/admin/customers/lists")).body.sheetsAccount).toBeNull()
    const res = await app.inject({
      ...{ method: "POST", url: "/cron/customers", headers: { authorization: `Bearer ${CRON}` } },
    })
    expect(res.json()).toMatchObject({ configured: false })
  })
})

describe("the customers page", () => {
  it("is for admins only", async () => {
    const { app } = await setup()
    for (const url of ["/admin/customers", "/admin/customers/lists", "/admin/customers/sources"]) {
      for (const who of [CANDIDATE, RECRUITER]) {
        expect((await app.inject({ url, headers: await auth.bearer(who) })).statusCode).toBe(403)
      }
      expect((await app.inject({ url })).statusCode).toBe(401)
    }
  })

  it("adds a customer by hand, once", async () => {
    const { call } = await setup()
    const add = (over: object = {}) =>
      call(STAFF, "POST", "/admin/customers", {
        ...{ programmeId: "core-dubai", sourceId: PARTNER, email: "Asha@Example.test " },
        ...{ name: "Asha Rao", phone: "98765 43210", ...over },
      })
    expect((await add({ phone: "123" })).body).toEqual({ error: "phone_unreadable" })
    expect((await add({ programmeId: "core-mars" })).status).toBe(404)
    expect((await add()).body.customer).toMatchObject({
      ...{ email: "asha@example.test", phone: "+919876543210", status: "open" },
    })
    expect(await add()).toEqual({ status: 409, body: { error: "already_a_customer" } })
  })

  it("gives the links of everyone who hasn't had one", async () => {
    const { call, upload } = await setup()
    await upload(false)
    const waiting = async (who = "not-sent") =>
      (await call(STAFF, "GET", `/admin/customers/links?who=${who}`)).body.customers
    const all = await waiting()
    expect(all).toHaveLength(2)
    expect(Object.keys(all[0]).sort()).toEqual(["email", "id", "link", "name", "phone"])
    await call(STAFF, "POST", "/admin/customers/links/shared", { ids: [all[0].id] })
    expect(await waiting()).toHaveLength(1)
    expect(await waiting("all")).toHaveLength(2)
  })
})

describe("channels", () => {
  it("count visits and keep the first one an account came through", async () => {
    const { call, db } = await setup()
    const added = await call(STAFF, "POST", "/admin/customers/sources", {
      ...{ kind: "channel", name: "Alumni group", slug: "alumni" },
    })
    expect(added.status).toBe(201)
    expect((await call(null, "POST", "/go/instagram")).body).toEqual({ found: true })
    expect((await call(null, "POST", "/go/nowhere")).body).toEqual({ found: false })
    await call(CANDIDATE, "POST", "/me/source", { slug: "instagram" })
    await call(CANDIDATE, "POST", "/me/source", { slug: "alumni" })
    expect(db.cameFrom.get(CANDIDATE)).toBe("Instagram")
    const { sources } = (await call(STAFF, "GET", "/admin/customers/sources")).body
    expect(sources.find((s: { id: string }) => s.id === INSTAGRAM)).toMatchObject({
      ...{ link: "https://web.hyperlynx.ai/go/instagram", visits: 1 },
    })
  })

  it("need their own name", async () => {
    const { call } = await setup()
    const add = (body: object) => call(STAFF, "POST", "/admin/customers/sources", body)
    expect((await add({ kind: "partner", name: "Sample Partner" })).body).toEqual({
      error: "name_taken",
    })
    expect((await add({ kind: "channel", name: "No link" })).status).toBe(400)
  })
})

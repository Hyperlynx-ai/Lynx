import { generateKeyPairSync } from "node:crypto"

import { afterEach, describe, expect, it, vi } from "vitest"

import { createOpenSheetsReader, createSheetsReader } from "./sheets.js"

const TABS = vi.hoisted(() => [
  {
    sheet: "Payments",
    data: [
      ["Email", "Contact", "Paid"],
      ["a@example.test", 919876543210, new Date("2026-12-31T23:30:00Z")],
      ["b@example.test", null, null],
      ["c@example.test", null, null],
      ["d@example.test", null, null],
    ],
  },
  { sheet: "Long", data: Array.from({ length: 5002 }, () => ["x"]) },
])
vi.mock("read-excel-file/node", () => ({ default: async () => TABS }))

const SHEET = "sheet-sheet-sheet-sheet"
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
const KEY = JSON.stringify({
  type: "service_account",
  client_email: "reader@sample-project.iam.gserviceaccount.com",
  private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
})

/** Google's two answers: the token, then whatever the test says. */
function google(answer: (url: URL) => Response) {
  const calls: URL[] = []
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = new URL(input)
      calls.push(url)
      return url.host === "oauth2.googleapis.com"
        ? Response.json({ access_token: "token", expires_in: 3600 })
        : answer(url)
    })
  )
  return calls
}
afterEach(() => vi.unstubAllGlobals())

describe("the Google Sheets reader", () => {
  it("isn't there without a usable key", () => {
    expect(createSheetsReader(undefined)).toBeUndefined()
    expect(createSheetsReader("not json")).toBeUndefined()
    expect(createSheetsReader('{"client_email": "x"}')).toBeUndefined()
    expect(createSheetsReader(KEY)?.account).toBe("reader@sample-project.iam.gserviceaccount.com")
  })

  it("reads a tab with its numbers intact, and signs in once", async () => {
    const calls = google(() =>
      Response.json({ valueRanges: [{ values: [["Email"], ["a@example.test", 919876543210]] }] })
    )
    const reader = createSheetsReader(KEY)!
    expect(await reader.read(SHEET, "Ravi's tab")).toEqual([
      ["Email"],
      ["a@example.test", 919876543210],
    ])
    await reader.read(SHEET, "Ravi's tab")
    expect(calls.map((c) => c.host)).toEqual([
      "oauth2.googleapis.com",
      "sheets.googleapis.com",
      "sheets.googleapis.com",
    ])
    expect(calls[1]!.searchParams.get("ranges")).toBe("'Ravi''s tab'!A1:Z5002")
    expect(calls[1]!.searchParams.get("valueRenderOption")).toBe("UNFORMATTED_VALUE")
  })

  it("shows each visible tab with its first rows", async () => {
    google((url) =>
      url.pathname.endsWith("values:batchGet")
        ? Response.json({ valueRanges: [{ values: [["Email"]] }, {}] })
        : Response.json({
            properties: { title: "Sample list" },
            sheets: [
              { properties: { title: "Payments" } },
              { properties: { title: "Old", hidden: true } },
              { properties: { title: "Empty" } },
            ],
          })
    )
    expect(await createSheetsReader(KEY)!.look(SHEET)).toEqual({
      title: "Sample list",
      tabs: [
        { name: "Payments", rows: [["Email"]] },
        { name: "Empty", rows: [] },
      ],
    })
  })

  it.each([
    [403, "not_shared"],
    [404, "not_found"],
    [400, "tab_missing"],
    [500, "sheets_unavailable"],
  ])("explains HTTP %i as %s", async (status, code) => {
    google(() => new Response("{}", { status }))
    await expect(createSheetsReader(KEY)!.read(SHEET, "Payments")).rejects.toMatchObject({ code })
  })

  it("doesn't take in half of a list that is too long", async () => {
    google(() =>
      Response.json({ valueRanges: [{ values: Array.from({ length: 5002 }, () => ["x"]) }] })
    )
    await expect(createSheetsReader(KEY)!.read(SHEET, "Payments")).rejects.toMatchObject({
      code: "too_many_rows",
    })
  })
})

describe("the reader for sheets that open with their link", () => {
  const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  const answer = (body: string | Uint8Array<ArrayBuffer>, type = XLSX, status = 200) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const headers = {
          "content-type": type,
          "content-disposition": "attachment; filename=\"x\"; filename*=UTF-8''Sample%20list.xlsx",
        }
        return new Response(body, { status, headers })
      })
    )
  const reader = createOpenSheetsReader()

  it("shows the tabs with their first rows, and has no address to share with", async () => {
    answer("file")
    expect(reader.account).toBeNull()
    const { title, tabs } = await reader.look(SHEET)
    expect(title).toBe("Sample list")
    expect(tabs.map((tab) => [tab.name, tab.rows.length])).toEqual([
      ["Payments", 4],
      ["Long", 4],
    ])
  })

  it("reads a tab with its numbers and times intact", async () => {
    answer("file")
    const rows = await reader.read(SHEET, "Payments")
    expect(rows).toHaveLength(5)
    expect(rows[1]).toEqual(["a@example.test", 919876543210, "2026-12-31T23:30:00"])
    await expect(reader.read(SHEET, "Gone")).rejects.toMatchObject({ code: "tab_missing" })
    await expect(reader.read(SHEET, "Long")).rejects.toMatchObject({ code: "too_many_rows" })
  })

  it("knows a private sheet by Google's sign-in page", async () => {
    answer("<html>", "text/html; charset=utf-8")
    await expect(reader.look(SHEET)).rejects.toMatchObject({ code: "not_shared" })
  })

  it.each([
    [401, "not_shared"],
    [404, "not_found"],
    [429, "sheets_unavailable"],
  ])("explains HTTP %i as %s", async (status, code) => {
    answer("", XLSX, status)
    await expect(reader.look(SHEET)).rejects.toMatchObject({ code })
  })

  it("stops at a file that is far too big", async () => {
    answer(new Uint8Array(10 * 1024 * 1024 + 1))
    await expect(reader.look(SHEET)).rejects.toMatchObject({ code: "too_many_rows" })
  })
})

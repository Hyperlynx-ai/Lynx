import { generateKeyPairSync } from "node:crypto"

import { afterEach, describe, expect, it, vi } from "vitest"

import { createSheetsReader } from "./sheets.js"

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

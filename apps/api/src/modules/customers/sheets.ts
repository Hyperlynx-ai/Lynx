import { importPKCS8, SignJWT } from "jose"
import readExcel from "read-excel-file/node"
import { z } from "zod"

import { ListCell, MAX_LIST_ROWS, toCells } from "../../shared/customers.js"

/**
 * Reads partners' Google Sheets (ADR 0017), and can't change them.
 *
 * With a service account the partner shares the sheet with the account's
 * address and it stays private. Without one we can only read a sheet that opens
 * for anyone who has its link; the admin page says what that means.
 */

export type SheetErrorCode =
  "not_shared" | "not_found" | "tab_missing" | "too_many_rows" | "sheets_unavailable"

export class SheetError extends Error {
  constructor(readonly code: SheetErrorCode) {
    super(code)
  }
}

export type SheetsReader = {
  /** The address a partner shares the sheet with; null: only open sheets can be read. */
  account: string | null
  /** The sheet's name, and the first rows of each of its tabs. */
  look(sheetId: string): Promise<{ title: string; tabs: { name: string; rows: ListCell[][] }[] }>
  /** All rows of a tab, the header row first. */
  read(sheetId: string, tab: string): Promise<ListCell[][]>
}

/** The parts we need of the JSON key file that Google makes for a service account. */
const ServiceAccount = z.object({
  client_email: z.email(),
  private_key: z.string().startsWith("-----BEGIN PRIVATE KEY-----"),
})

const TOKEN_URL = "https://oauth2.googleapis.com/token"
const SHEETS_URL = "https://sheets.googleapis.com/v4/spreadsheets"
const TIMEOUT = 15_000

const Rows = z.object({ values: z.array(z.array(ListCell)).default([]) })
const Values = z.object({ valueRanges: z.array(Rows) })
const About = z.object({
  properties: z.object({ title: z.string() }),
  sheets: z.array(
    z.object({
      properties: z.object({
        title: z.string(),
        sheetType: z.string().default("GRID"),
        hidden: z.boolean().default(false),
      }),
    })
  ),
})

/** Undefined when the key is missing or isn't a service account's key file. */
export function createSheetsReader(keyFile: string | undefined): SheetsReader | undefined {
  let json: unknown
  try {
    json = JSON.parse(keyFile ?? "")
  } catch {
    return undefined
  }
  const key = ServiceAccount.safeParse(json)
  if (!key.success) return undefined
  const { client_email: account, private_key: privateKey } = key.data
  let token: { value: string; until: number } | undefined

  async function accessToken(): Promise<string> {
    if (token && token.until > Date.now()) return token.value
    const assertion = await new SignJWT({
      scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
    })
      .setProtectedHeader({ alg: "RS256", typ: "JWT" })
      .setIssuer(account)
      .setAudience(TOKEN_URL)
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(await importPKCS8(privateKey, "RS256"))
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
      signal: AbortSignal.timeout(TIMEOUT),
    })
    if (!res.ok) throw new SheetError("sheets_unavailable")
    const body = z
      .object({ access_token: z.string(), expires_in: z.number() })
      .parse(await res.json())
    token = { value: body.access_token, until: Date.now() + (body.expires_in - 60) * 1000 }
    return token.value
  }

  async function get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    try {
      const res = await fetch(`${SHEETS_URL}/${path}`, {
        headers: { Authorization: `Bearer ${await accessToken()}` },
        signal: AbortSignal.timeout(TIMEOUT),
      })
      if (res.status === 403) throw new SheetError("not_shared")
      if (res.status === 404) throw new SheetError("not_found")
      // The range names a tab that isn't there (any more).
      if (res.status === 400) throw new SheetError("tab_missing")
      if (!res.ok) throw new SheetError("sheets_unavailable")
      return schema.parse(await res.json())
    } catch (error) {
      if (error instanceof SheetError) throw error
      // No connection, too slow, or an answer we don't know.
      throw new SheetError("sheets_unavailable")
    }
  }

  const values = async (sheetId: string, ranges: string[]) => {
    // Numbers as numbers: a formatted phone number may have lost its digits.
    const query = new URLSearchParams({ valueRenderOption: "UNFORMATTED_VALUE" })
    for (const range of ranges) query.append("ranges", range)
    return (await get(`${sheetId}/values:batchGet?${query}`, Values)).valueRanges.map(
      (range) => range.values
    )
  }
  const range = (tab: string, rows: number) => `'${tab.replaceAll("'", "''")}'!A1:Z${rows}`

  return {
    account,
    async look(sheetId) {
      const about = await get(
        `${sheetId}?fields=properties.title,sheets.properties(title,sheetType,hidden)`,
        About
      )
      const tabs = about.sheets
        .map((sheet) => sheet.properties)
        .filter((tab) => tab.sheetType === "GRID" && !tab.hidden)
        .slice(0, 20)
      const rows = tabs.length
        ? await values(
            sheetId,
            tabs.map((tab) => range(tab.title, 4))
          )
        : []
      return {
        title: about.properties.title,
        tabs: tabs.map((tab, i) => ({ name: tab.title, rows: rows[i] ?? [] })),
      }
    },
    async read(sheetId, tab) {
      const [rows = []] = await values(sheetId, [range(tab, MAX_LIST_ROWS + 2)])
      if (rows.length > MAX_LIST_ROWS + 1) throw new SheetError("too_many_rows")
      return rows
    },
  }
}

/** Far more than 5,000 rows of contact details. */
const MAX_FILE = 10 * 1024 * 1024

/** The whole sheet as an Excel file, which keeps its tabs and its numbers intact. */
async function openFile(sheetId: string): Promise<{ title: string; file: Buffer }> {
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx`, {
    signal: AbortSignal.timeout(TIMEOUT),
  })
  if (res.status === 404 || res.status === 410) throw new SheetError("not_found")
  if (res.status === 401 || res.status === 403) throw new SheetError("not_shared")
  if (!res.ok || !res.body) throw new SheetError("sheets_unavailable")
  // A private sheet sends us to Google's sign-in page instead.
  if (!res.headers.get("content-type")?.includes("spreadsheetml")) {
    throw new SheetError("not_shared")
  }
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of res.body) {
    size += part.byteLength
    if (size > MAX_FILE) throw new SheetError("too_many_rows")
    parts.push(part)
  }
  const name = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get("content-disposition") ?? "")?.[1]
  return {
    title: name ? decodeURIComponent(name).replace(/\.xlsx$/i, "") : "Google Sheet",
    file: Buffer.concat(parts),
  }
}

/** Reads sheets that open for anyone who has the link. */
export function createOpenSheetsReader(): SheetsReader {
  async function open(sheetId: string) {
    try {
      const { title, file } = await openFile(sheetId)
      const tabs = (await readExcel(file)).map(({ sheet, data }) => ({
        name: sheet,
        rows: data.map(toCells),
      }))
      return { title, tabs }
    } catch (error) {
      if (error instanceof SheetError) throw error
      // No connection, too slow, or a file we can't read.
      throw new SheetError("sheets_unavailable")
    }
  }
  return {
    account: null,
    async look(sheetId) {
      const { title, tabs } = await open(sheetId)
      return {
        title,
        tabs: tabs.slice(0, 20).map(({ name, rows }) => ({ name, rows: rows.slice(0, 4) })),
      }
    },
    async read(sheetId, tab) {
      const rows = (await open(sheetId)).tabs.find(({ name }) => name === tab)?.rows
      if (!rows) throw new SheetError("tab_missing")
      if (rows.length > MAX_LIST_ROWS + 1) throw new SheetError("too_many_rows")
      return rows
    },
  }
}

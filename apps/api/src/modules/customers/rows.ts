import { createHash } from "node:crypto"

import { z } from "zod"

import type { ListCell, ListColumns, ListField, RowProblem } from "../../shared/customers.js"

/**
 * Cleans the rows of a partner's list (chunk 9.2). Nothing is guessed: what
 * can't be read is left out and named as a problem for an admin to look at.
 * public.customer_rows_import() then decides who is new.
 */

/** One row, as public.customer_rows_import() takes it. */
export type CleanRow = {
  key: string
  line: number
  name: string | null
  email: string | null
  phone: string | null
  payment_ref: string | null
  paid_at: string | null
  problems: RowProblem[]
  /** It can't be added. */
  blocked: boolean
}

const Email = z.email().max(320)
/** Partners' dates have no time zone; the partners are in India (UTC+5:30). */
const INDIA = 5.5 * 3_600_000
const DAY = 86_400_000
/** Day 0 of spreadsheets' date numbers is 30 December 1899. */
const SERIAL_START = Date.UTC(1899, 11, 30)

const text = (cell: ListCell | undefined) =>
  cell === null || cell === undefined ? "" : String(cell).replace(/\s+/g, " ").trim()

/** "+919876543210", or null if the number isn't clear. */
export function readPhone(cell: ListCell | undefined): string | null {
  const given = typeof cell === "number" ? Math.round(cell).toFixed(0) : text(cell)
  // 9.19877E+11: a spreadsheet has dropped the last digits.
  if (/[a-z]/i.test(given)) return null
  const international = /^\s*(\+|00)/.test(given)
  const digits = given.replace(/\D/g, "").replace(/^00/, "")
  if (!international && /^0?[6-9]\d{9}$/.test(digits)) return `+91${digits.slice(-10)}`
  if (international ? /^\d{8,15}$/.test(digits) : /^[1-9]\d{10,14}$/.test(digits)) {
    return `+${digits}`
  }
  return null
}

const SLASHED = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/

/**
 * Whether 05/06/2026 is 5 June or 6 May in this column: some other date in it
 * has to settle that, otherwise it is unknown.
 */
function dayComesFirst(cells: ListCell[]): boolean | null {
  let day = false
  let month = false
  for (const cell of cells) {
    const parts = SLASHED.exec(text(cell))
    if (parts && Number(parts[1]) > 12) day = true
    if (parts && Number(parts[2]) > 12) month = true
  }
  return day === month ? null : day
}

/** When it was paid, as an ISO time, or null if that isn't clear. */
export function readDate(cell: ListCell | undefined, dayFirst: boolean | null): string | null {
  const iso = (time: number) => {
    const date = new Date(time)
    // Anything else is a wrong column or a typing error.
    return date.getUTCFullYear() >= 2015 && date.getUTCFullYear() <= 2100
      ? date.toISOString()
      : null
  }
  if (typeof cell === "number") {
    return iso(SERIAL_START + Math.round((cell * DAY) / 1000) * 1000 - INDIA)
  }
  const given = text(cell)
  const local = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/.exec(
    given
  )
  if (local) {
    const [year, month, day, hour = 0, minute = 0, second = 0] = local
      .slice(1)
      .map((part) => (part === undefined ? undefined : Number(part)))
    return at(year!, month!, day!, hour, minute, second)
  }
  if (/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:?\d{2})$/.test(given)) {
    const time = Date.parse(given)
    return Number.isNaN(time) ? null : iso(time)
  }
  const parts = SLASHED.exec(given)
  if (!parts || dayFirst === null) return null
  const [first, second, year, hour, minute, seconds] = parts
    .slice(1)
    .map((part) => (part === undefined ? 0 : Number(part)))
  return at(
    year!,
    dayFirst ? second! : first!,
    dayFirst ? first! : second!,
    hour!,
    minute!,
    seconds!
  )

  function at(y: number, mo: number, d: number, h: number, mi: number, s: number) {
    const time = Date.UTC(y, mo - 1, d, h, mi, s)
    // Date.UTC turns 31 February into March.
    return new Date(time).getUTCDate() === d && mo <= 12 && h < 24 ? iso(time - INDIA) : null
  }
}

const isEmpty = (row: ListCell[]) => row.every((cell) => text(cell) === "")

/**
 * The rows of a list whose first row holds the headers, or null when a column
 * we rely on is gone (the partner changed the list).
 */
export function readRows(table: ListCell[][], columns: ListColumns): CleanRow[] | null {
  const headers = (table[0] ?? []).map(text)
  const at: Partial<Record<ListField, number>> = {}
  for (const [field, header] of Object.entries(columns) as [ListField, string | undefined][]) {
    if (!header) continue
    const index = headers.indexOf(header.replace(/\s+/g, " ").trim())
    if (index < 0) return null
    at[field] = index
  }
  const cell = (row: ListCell[], field: ListField) =>
    at[field] === undefined ? undefined : (row[at[field]] ?? null)
  const dayFirst = dayComesFirst(table.slice(1).map((row) => cell(row, "paidAt") ?? null))

  const seen = new Set<string>()
  const rows: CleanRow[] = []
  table.forEach((row, index) => {
    if (index === 0 || isEmpty(row)) return
    const line = index + 1
    const problems: RowProblem[] = []
    let blocked = false

    const address = text(cell(row, "email"))
      .replace(/^mailto:/i, "")
      .toLowerCase()
    const email = Email.safeParse(address).success ? address : null
    if (!email) {
      problems.push(address ? "email_invalid" : "email_missing")
      blocked = true
    }
    const phone = readPhone(cell(row, "phone"))
    if (!phone && text(cell(row, "phone"))) problems.push("phone_unreadable")
    const paidAt = readDate(cell(row, "paidAt"), dayFirst)
    if (!paidAt && text(cell(row, "paidAt"))) problems.push("date_unreadable")
    const paymentRef = text(cell(row, "paymentRef")).slice(0, 100) || null

    let key = paymentRef
      ? `pay:${paymentRef}`
      : email
        ? `email:${createHash("sha256").update(email).digest("hex")}`
        : `line:${line}`
    if (seen.has(key)) {
      problems.push("repeated")
      blocked = true
      key = `${key}#${line}`
    }
    seen.add(key)
    rows.push({
      key,
      line,
      name: text(cell(row, "name")).slice(0, 200) || null,
      // What was typed stays visible to the admin who has to correct it.
      email: email ?? (address.slice(0, 320) || null),
      phone,
      payment_ref: paymentRef,
      paid_at: paidAt,
      problems,
      blocked,
    })
  })
  return rows
}

// GENERATED from packages/shared/src/customers.ts by scripts/shared-sync.mjs.
// Do not edit: change the original and run `pnpm shared:sync`.

import { z } from "zod"

/**
 * Customers of the Academy's programmes and the lists they come from
 * (chunk 9.2, ADR 0017). The codes here are the ones in
 * supabase/migrations/*_customers.sql.
 */

export const CustomerStatus = z.enum(["open", "joined", "cancelled"])
export type CustomerStatus = z.infer<typeof CustomerStatus>

/** What the admin page calls each stage. Chunk 9.3 adds the ones after joining. */
export const CUSTOMER_STATUSES: Record<CustomerStatus, string> = {
  open: "Not joined yet",
  joined: "Joined",
  cancelled: "Cancelled",
}

export const SourceKind = z.enum(["partner", "channel"])
export type SourceKind = z.infer<typeof SourceKind>

export const ListKind = z.enum(["google_sheet", "upload"])
export type ListKind = z.infer<typeof ListKind>

/** The address part of a channel's short link: /go/<slug>. */
export const SourceSlug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/)

/** What we take from a partner's list. Everything else in it is ignored. */
export const LIST_FIELDS = ["email", "name", "phone", "paymentRef", "paidAt"] as const
export type ListField = (typeof LIST_FIELDS)[number]

export const LIST_FIELD_LABELS: Record<ListField, string> = {
  email: "Email",
  name: "Name",
  phone: "Phone",
  paymentRef: "Payment number",
  paidAt: "Payment date",
}

const Header = z.string().trim().min(1).max(200)

/** Our field -> the header of the partner's column that holds it. */
export const ListColumns = z.object({
  email: Header,
  name: Header.optional(),
  phone: Header.optional(),
  paymentRef: Header.optional(),
  paidAt: Header.optional(),
})
export type ListColumns = z.infer<typeof ListColumns>

/** One cell of a list. Dates are text without a time zone: "2026-12-31T18:05:00". */
export const ListCell = z.union([z.string().max(2000), z.number(), z.boolean(), z.null()])
export type ListCell = z.infer<typeof ListCell>

/** A row of an Excel file as cells; a date keeps the time it shows in the file. */
export function toCells(row: unknown[]): ListCell[] {
  return row.map((value) => {
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 19)
    }
    if (typeof value === "number" || typeof value === "boolean") return value
    return value === null || value === undefined ? null : String(value).slice(0, 2000)
  })
}

/** More rows than any partner sends; a longer file is split. */
export const MAX_LIST_ROWS = 5000

/** Why a row couldn't be added, or what an admin should know about it. */
export const ROW_PROBLEMS = {
  email_missing: "No email address",
  email_invalid: "The email address isn't valid",
  repeated: "The same payment is in the list twice",
  phone_unreadable: "The phone number can't be read",
  date_unreadable: "The payment date can't be read",
} as const
export type RowProblem = keyof typeof ROW_PROBLEMS

/** What one reading of a list did (or, in a preview, would do). */
export const ImportCounts = z.object({
  added: z.number(),
  updated: z.number(),
  unchanged: z.number(),
  duplicates: z.number(),
  problems: z.number(),
  missing: z.number(),
})
export type ImportCounts = z.infer<typeof ImportCounts>

/** Headers we recognise, most exact first. Compared without case, spaces or signs. */
const KNOWN_HEADERS: Record<ListField, string[]> = {
  email: ["email", "emailaddress", "emailid", "mail", "customeremail"],
  name: ["customername", "name", "fullname", "candidatename"],
  phone: [
    "contact",
    "phone",
    "phonenumber",
    "mobile",
    "mobilenumber",
    "contactnumber",
    "whatsappnumber",
  ],
  paymentRef: ["paymentid", "paymentreference", "paymentref", "transactionid", "orderid"],
  paidAt: ["timestamp", "paymentdate", "paidat", "date", "createdat"],
}

const plain = (header: string) => header.toLowerCase().replace(/[^a-z0-9]/g, "")

/** A first match of a list's columns to ours, for the admin to check. */
export function guessColumns(headers: string[]): Partial<Record<ListField, string>> {
  const columns: Partial<Record<ListField, string>> = {}
  const used = new Set<string>()
  for (const field of LIST_FIELDS) {
    for (const known of KNOWN_HEADERS[field]) {
      const header = headers.find((h) => !used.has(h) && plain(h) === known)
      if (!header) continue
      columns[field] = header
      used.add(header)
      break
    }
  }
  return columns
}

/** The id in a Google Sheet's link, or null if it isn't one. */
export function sheetIdFrom(link: string): string | null {
  return (
    /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{20,100})(?:[/?#]|$)/.exec(
      link.trim()
    )?.[1] ?? null
  )
}

/** A short link's address from a channel's name: "WhatsApp group" -> "whatsapp-group". */
export function slugFrom(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "")
}

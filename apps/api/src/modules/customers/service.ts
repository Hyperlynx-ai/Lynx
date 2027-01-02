import type { FastifyBaseLogger } from "fastify"

import type { ImportCounts } from "../../shared/customers.js"
import { readRows } from "./rows.js"
import { SheetError, type SheetErrorCode, type SheetsReader } from "./sheets.js"
import type { CustomerStore, ListRow } from "./store.js"

export type ReadError = SheetErrorCode | "columns_changed" | "read_failed"
export type ReadResult = { ok: true; counts: ImportCounts } | { ok: false; error: ReadError }

/** Reads one partner's Google Sheet and takes in what is new. */
export async function readSheetList(
  store: CustomerStore,
  sheets: SheetsReader,
  list: ListRow,
  log: FastifyBaseLogger
): Promise<ReadResult> {
  let failure: ReadError
  try {
    const rows = readRows(await sheets.read(list.sheet_id!, list.sheet_tab!), list.columns)
    if (rows) return { ok: true, counts: await store.importRows(list.id, rows, false) }
    failure = "columns_changed"
  } catch (error) {
    failure = error instanceof SheetError ? error.code : "read_failed"
    // Never the error itself: it could quote a customer's row, and logs stay.
    if (failure === "read_failed") log.error({ list: list.id }, "a customer list couldn't be read")
  }
  await store.listFailed(list.id, failure)
  return { ok: false, error: failure }
}

/** Every active sheet, one after the other. Totals only: workflow logs are public. */
export async function readAllSheets(
  store: CustomerStore,
  sheets: SheetsReader,
  log: FastifyBaseLogger
) {
  const total = { lists: 0, failed: 0, added: 0, problems: 0 }
  for (const list of await store.lists()) {
    if (list.kind !== "google_sheet" || !list.is_active) continue
    total.lists += 1
    const result = await readSheetList(store, sheets, list, log)
    if (result.ok) {
      total.added += result.counts.added
      total.problems += result.counts.problems + result.counts.duplicates
    } else {
      total.failed += 1
    }
  }
  return total
}

import type { ListCell } from "@lynx/shared/customers"

export type FileSheet = { name: string; rows: ListCell[][] }

/** Cells as our API takes them; a date keeps the time it shows in the file. */
export function toCells(row: unknown[]): ListCell[] {
  return row.map((value) => {
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 19)
    }
    if (typeof value === "number" || typeof value === "boolean") return value
    return value === null || value === undefined ? null : String(value).slice(0, 2000)
  })
}

/**
 * Reads a partner's Excel or CSV file in the browser, so that only the columns
 * an admin picks are ever sent. Throws when it is neither.
 */
export async function readListFile(file: File): Promise<FileSheet[]> {
  const isExcel = /\.xlsx$/i.test(file.name)
  if (!isExcel && !/\.(csv|tsv|txt)$/i.test(file.name)) throw new Error("unsupported")
  // Loaded when needed: nobody else pays for these.
  if (isExcel) {
    const { default: readExcel } = await import("read-excel-file/browser")
    const sheets = await readExcel(file)
    return sheets
      .map(({ sheet, data }) => ({ name: sheet, rows: data.map(toCells) }))
      .filter((sheet) => sheet.rows.length > 1)
  }
  const { default: Papa } = await import("papaparse")
  const { data } = Papa.parse<string[]>((await file.text()).replace(/^\uFEFF/, ""), {
    skipEmptyLines: false,
  })
  const rows = data.map(toCells)
  return rows.length > 1 ? [{ name: file.name, rows }] : []
}

export type LinkRow = {
  name: string | null
  email: string | null
  phone: string | null
  link: string | null
}

/**
 * One cell of a CSV file. A spreadsheet runs text that starts like a formula,
 * and these names were typed by strangers: a leading apostrophe keeps it text.
 */
function cell(value: string | null): string {
  const text = value ?? ""
  const safe = /^[=+\-@\t\r]/.test(text) && !/^\+\d+$/.test(text) ? `'${text}` : text
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

/** A file of personal links that Excel and Google Sheets open, for sending them by hand. */
export function linksCsv(rows: LinkRow[]): string {
  const lines = [
    ["Name", "Email", "Phone", "Personal link"],
    ...rows.map((r) => [r.name, r.email, r.phone, r.link]),
  ]
  // The mark at the start tells Excel that names in any script are UTF-8.
  return `\uFEFF${lines.map((line) => line.map(cell).join(",")).join("\r\n")}\r\n`
}

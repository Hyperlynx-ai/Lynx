/**
 * A name short enough for a button label ("Approve Acme"): pill buttons don't
 * wrap, so long company or person names are cut with an ellipsis. Never use
 * it for numbers, dates or anything compared (skill: worst-case data).
 */
export function shortLabel(name: string, max = 24): string {
  const trimmed = name.trim()
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1).trimEnd()}…`
}

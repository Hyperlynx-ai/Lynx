import type { Intake } from "@/lib/intake/api"

/**
 * Two answers of the API about one form, which may arrive in any order: a save
 * of the text, and the reading of a document, run side by side. The later save
 * counts; a CV isn't part of the form, so one that either of them knows stays.
 */
export function combine(now: Intake, next: Intake): Intake {
  const form = next.savedAt >= now.savedAt ? next : now
  const cv = next.cv ?? now.cv
  if (form.cv?.id === cv?.id) return form
  // Asking Lynx to read what it has read already costs nothing.
  return { ...form, cv, toRead: Boolean(cv && form.linkedin) }
}

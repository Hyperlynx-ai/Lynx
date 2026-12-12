import type { CandidateRow } from "../candidates/store.js"
import type { FactRow } from "../facts/store.js"
import {
  COUNTRIES,
  EDUCATION_LEVELS,
  EXPERIENCE_LEVELS,
  PATHWAYS,
  VISA_STATUSES,
} from "../../shared/candidate.js"

/** The end of a fact's id (random in a UUID): how Lynx names a fact to correct it (7.2). */
export const shortId = (id: string) => id.replace(/-/g, "").slice(-8)

/** Most facts Lynx is given (the newest): enough to know someone, short enough to send. */
export const CONTEXT_FACTS = 150

/** What services/ai's lynx_chat expects as `context` (snake_case, Python). */
export type ChatContext = {
  first_name: string | null
  page: string | null
  today: string
  profile: {
    target_roles: string[]
    countries: string[]
    experience_level: string | null
    education_level: string | null
    pathways: string[]
    work_authorization: string | null
    current_location: string | null
  } | null
  /** `id` is the start of the fact's id, so Lynx can correct it (7.2). */
  facts: { id: string; category: string; text: string }[]
}

function label<T extends Record<string, string>>(labels: T, key: string | null): string | null {
  return key && key in labels ? labels[key as keyof T]! : null
}

/**
 * The candidate as Lynx sees them: first name, profile answers as words, and
 * the newest facts. Never contact details (phone) or consent settings.
 */
export function candidateContext(input: {
  firstName: string | null
  candidate: CandidateRow | null
  facts: FactRow[]
  page: string | undefined
  now?: Date
}): ChatContext {
  const { candidate } = input
  return {
    first_name: input.firstName,
    page: input.page ?? null,
    today: (input.now ?? new Date()).toISOString().slice(0, 10),
    profile: candidate
      ? {
          target_roles: candidate.target_roles,
          countries: candidate.countries.map((code) => label(COUNTRIES, code) ?? code),
          experience_level: label(EXPERIENCE_LEVELS, candidate.experience_level),
          education_level: label(EDUCATION_LEVELS, candidate.education_level),
          pathways: candidate.pathways.map((p) => label(PATHWAYS, p) ?? p),
          work_authorization: label(VISA_STATUSES, candidate.visa_status),
          current_location: candidate.current_location,
        }
      : null,
    facts: input.facts
      .slice(-CONTEXT_FACTS)
      .map((fact) => ({ id: shortId(fact.id), category: fact.category, text: fact.text })),
  }
}

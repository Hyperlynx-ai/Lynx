import type { paths } from "@lynx/types/api"
import type { SearchInput } from "@lynx/shared/search"

import { apiFetchAsUser } from "@/lib/api/server"

export type SearchView =
  paths["/recruiter/searches"]["post"]["responses"]["200"]["content"]["application/json"]["search"]
export type CandidateResult = SearchView["candidates"][number]

/**
 * Runs a candidate search (6.2), or gets the same search made in the last 15
 * minutes: reloading the page doesn't ask Lynx again. Null with the API's
 * error when it failed ("company_not_approved", "job_not_found", ...).
 */
export async function runSearch(
  input: SearchInput
): Promise<{ search: SearchView; error?: undefined } | { search: null; error: string }> {
  const res = await apiFetchAsUser("/recruiter/searches", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })
  const body = (await res.json().catch(() => null)) as {
    search?: SearchView
    error?: string
  } | null
  if (res.ok && body?.search) return { search: body.search }
  return { search: null, error: body?.error ?? `http_${res.status}` }
}

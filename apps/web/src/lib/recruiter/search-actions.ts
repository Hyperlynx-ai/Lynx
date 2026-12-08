"use server"

import { apiFetchAsUser } from "@/lib/api/server"

export type RerankResult = { ok: true } | { ok: false; error: string }

/**
 * Asks Lynx for its second look at a search's top results (6.2). Takes up to
 * a minute or two; the API makes sure it runs once, so calling it again while
 * it runs is harmless.
 */
export async function rerankSearch(id: string): Promise<RerankResult> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "invalid_input" }
  const res = await apiFetchAsUser(`/recruiter/searches/${id}/rerank`, { method: "POST" })
  if (res.ok) return { ok: true }
  const body = (await res.json().catch(() => null)) as { error?: string } | null
  return { ok: false, error: body?.error ?? `http_${res.status}` }
}

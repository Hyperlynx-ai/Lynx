import { apiFetchAsUser } from "@/lib/api/server"

const UUID = /^[0-9a-f-]{36}$/i

/**
 * Asks Lynx for its second look at a search's top results (6.2). A route, not
 * a server action: it takes up to a minute or two, and Next runs a page's
 * server actions one at a time, so an action would hold up adding someone to
 * a shortlist meanwhile (6.3). The API makes sure it runs once, so asking
 * again while it runs is harmless. JSON only, so a plain cross-site form
 * can't trigger it.
 */
export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "invalid_input" }, { status: 415 })
  }
  const body = (await request.json().catch(() => null)) as { id?: unknown } | null
  const id = typeof body?.id === "string" ? body.id : ""
  if (!UUID.test(id)) return Response.json({ error: "invalid_input" }, { status: 400 })

  const res = await apiFetchAsUser(`/recruiter/searches/${id}/rerank`, { method: "POST" })
  if (res.ok) return Response.json({ ok: true })
  const data = (await res.json().catch(() => null)) as { error?: string } | null
  return Response.json({ error: data?.error ?? `http_${res.status}` }, { status: res.status })
}

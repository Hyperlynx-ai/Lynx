import { apiFetchAsUser } from "@/lib/api/server"

/** What the form asks the API for while it is open, by the last part of the address. */
const PARTS: Record<string, { method: "PATCH" | "POST"; path: string }> = {
  save: { method: "PATCH", path: "" },
  linkedin: { method: "POST", path: "/linkedin" },
  read: { method: "POST", path: "/read" },
  // The CV belongs to the account, not to the form.
  cv: { method: "POST", path: "/cvs" },
}

/**
 * Saving the intake form and reading its documents (9.3). A route, not server
 * actions: Next runs a page's actions one at a time, so a save would wait
 * behind a reading of a minute. JSON only, so that a plain cross-site form
 * can't trigger it; the API checks who may do what.
 */
export async function POST(request: Request, { params }: { params: Promise<{ part: string }> }) {
  const { part: name } = await params
  const part = PARTS[name]
  const programme = new URL(request.url).searchParams.get("programme") ?? ""
  if (!part) return Response.json({ error: "not_found" }, { status: 404 })
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "invalid_input" }, { status: 415 })
  }
  if (!/^[a-z0-9-]{1,40}$/.test(programme)) {
    return Response.json({ error: "invalid_input" }, { status: 400 })
  }
  const form = `/me/programmes/${programme}/intake`
  let res = await apiFetchAsUser(name === "cv" ? part.path : `${form}${part.path}`, {
    method: part.method,
    headers: { "Content-Type": "application/json" },
    body: await request.text(),
  })
  // The form as it is with the new CV.
  if (name === "cv" && res.ok) res = await apiFetchAsUser(form)
  const data: unknown = await res.json().catch(() => ({ error: `http_${res.status}` }))
  return Response.json(data, { status: res.status })
}

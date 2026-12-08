"use server"

import { revalidatePath } from "next/cache"

import { apiFetchAsUser } from "@/lib/api/server"

/**
 * The Hyperlynx team's decision on a proctored interview (chunk 5.6): clear
 * the flags (the badge stands) or uphold them with a note for the candidate.
 */
export async function reviewIntegrity(
  id: string,
  decision: "cleared" | "upheld",
  note: string | null
) {
  const res = await apiFetchAsUser(`/admin/interviews/${encodeURIComponent(id)}/review`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decision, note }),
  })
  revalidatePath("/admin/interviews")
  revalidatePath(`/admin/interviews/${id}`)
  return { ok: res.ok }
}

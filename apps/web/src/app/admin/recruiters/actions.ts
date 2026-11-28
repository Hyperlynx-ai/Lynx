"use server"

import { revalidatePath } from "next/cache"

import { apiFetchAsUser } from "@/lib/api/server"

/** Approve a recruiter company (it becomes affiliated) or reject it with a note. */
export async function reviewCompany(
  id: string,
  decision: "approve" | "reject",
  note: string | null
) {
  const res = await apiFetchAsUser(`/admin/recruiters/${encodeURIComponent(id)}/review`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decision, note }),
  })
  revalidatePath("/admin/recruiters")
  return { ok: res.ok }
}

"use server"

import { revalidatePath } from "next/cache"

import { apiFetchAsUser } from "@/lib/api/server"

/** Gives the place behind a personal link to the signed-in account. */
export async function joinProgramme(token: string): Promise<{ ok: boolean; error?: string }> {
  const res = await apiFetchAsUser("/me/programmes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  })
  if (res.ok) {
    revalidatePath("/app", "layout")
    return { ok: true }
  }
  const body = (await res.json().catch(() => null)) as { error?: string } | null
  return { ok: false, error: body?.error }
}

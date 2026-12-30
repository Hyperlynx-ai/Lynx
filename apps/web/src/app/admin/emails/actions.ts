"use server"

import { revalidatePath } from "next/cache"

import type { EmailKind } from "@lynx/shared/emails"

import { apiFetchAsUser } from "@/lib/api/server"

/** Saves the team's note in the next newsletter; an empty one removes it. */
export async function saveNewsletterNote(input: {
  issue: string
  note: string
}): Promise<{ ok: true } | { error: string }> {
  const res = await apiFetchAsUser("/admin/emails/newsletter-note", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })
  revalidatePath("/admin/emails")
  if (res.ok) return { ok: true }
  const data = (await res.json().catch(() => null)) as { error?: string } | null
  return { error: data?.error ?? `http_${res.status}` }
}

/** Sends one email with made-up data to the signed-in admin's own address. */
export async function sendTestEmail(kind: EmailKind): Promise<{ to: string } | { error: string }> {
  const res = await apiFetchAsUser("/admin/emails/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind }),
  })
  revalidatePath("/admin/emails")
  const data = (await res.json().catch(() => null)) as { to?: string; error?: string } | null
  return res.ok && data?.to ? { to: data.to } : { error: data?.error ?? `http_${res.status}` }
}

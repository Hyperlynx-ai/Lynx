"use server"

import { revalidatePath } from "next/cache"

import type { EmailChoice } from "@lynx/shared/emails"

import { apiFetchAsUser } from "@/lib/api/server"

import { fetchWithEmailLink } from "./api"

export type SetEmailChoice = (choice: EmailChoice) => Promise<{ ok: boolean }>

/** Turns one kind of email on or off for the signed-in person. */
export async function setEmailChoice(choice: EmailChoice): Promise<{ ok: boolean }> {
  const res = await apiFetchAsUser("/me/email-preferences", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(choice),
  })
  revalidatePath("/", "layout")
  return { ok: res.ok }
}

/** The same from a link in an email, without signing in. */
export async function setEmailChoiceByLink(
  token: string,
  choice: EmailChoice
): Promise<{ ok: boolean }> {
  const res = await fetchWithEmailLink("set", { token, ...choice })
  return { ok: res.ok }
}

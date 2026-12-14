import type { EmailCategory, EmailChoice } from "@lynx/shared/emails"

import { apiBaseUrl, apiFetchAsUser } from "@/lib/api/server"

/** Which emails the signed-in person gets; null when the API didn't answer. */
export async function getEmailChoices(): Promise<EmailChoice[] | null> {
  const res = await apiFetchAsUser("/me/email-preferences")
  return res.ok ? ((await res.json()) as { choices: EmailChoice[] }).choices : null
}

/** Calls the routes behind an email's links: no sign-in, the signed token says who. */
export function fetchWithEmailLink(path: "open" | "set", body: object): Promise<Response> {
  return fetch(`${apiBaseUrl()}/email-preferences/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  })
}

export type EmailLink = { category: EmailCategory; choices: EmailChoice[] }

/** What a turn-off link is about; "invalid" when it isn't one of ours. */
export async function openEmailLink(token: string): Promise<EmailLink | "invalid" | "unavailable"> {
  const res = await fetchWithEmailLink("open", { token }).catch(() => null)
  if (res?.ok) return (await res.json()) as EmailLink
  return res && res.status < 500 ? "invalid" : "unavailable"
}

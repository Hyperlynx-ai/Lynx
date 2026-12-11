import {
  type LynxCard,
  type LynxCardAction,
  type LynxChat,
  type LynxLimit,
  type LynxMessage,
  type LynxMessageInput,
  type LynxStreamEvent,
  readNdjson,
} from "@lynx/shared/lynx"

import { createClient } from "@/lib/supabase/client"

/**
 * Lynx's chats from the browser (7.1): calls apps/api through the /api
 * rewrite with the signed-in user's token, so a reply streams straight to the
 * page (no server action or route in between).
 */

/** A refusal from the API: "daily_limit", "chat_full", "ai_failed", ... */
export class LynxApiError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const { data } = await createClient().auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new LynxApiError("signed_out")
  const headers = new Headers(init.headers)
  headers.set("Authorization", `Bearer ${token}`)
  let res: Response
  try {
    res = await fetch(`/api${path}`, { ...init, headers, cache: "no-store" })
  } catch {
    throw new LynxApiError("network")
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new LynxApiError(body?.error ?? `http_${res.status}`)
  }
  return res
}

export async function listChats(): Promise<{ chats: LynxChat[]; limit: LynxLimit }> {
  return (await call("/lynx/chats")).json()
}

export async function getChat(id: string): Promise<{ chat: LynxChat; messages: LynxMessage[] }> {
  return (await call(`/lynx/chats/${id}`)).json()
}

export async function renameChat(id: string, title: string): Promise<LynxChat> {
  const res = await call(`/lynx/chats/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  })
  return res.json()
}

export async function deleteChat(id: string): Promise<void> {
  await call(`/lynx/chats/${id}`, { method: "DELETE" })
}

/** Sends a message and yields Lynx's reply as it streams. */
export async function* sendMessage(input: LynxMessageInput): AsyncGenerator<LynxStreamEvent> {
  const res = await call("/lynx/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })
  if (!res.body) throw new LynxApiError("ai_failed")
  try {
    for await (const event of readNdjson(res.body)) yield event as LynxStreamEvent
  } catch (error) {
    if (error instanceof LynxApiError) throw error
    throw new LynxApiError("network")
  }
}

/** Undoes a fact Lynx saved, or applies or dismisses a CV edit it drafted (7.2). */
export async function actOnCard(
  messageId: string,
  index: number,
  action: LynxCardAction["action"]
): Promise<LynxCard> {
  const res = await call(`/lynx/messages/${messageId}/cards/${index}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  })
  return ((await res.json()) as { card: LynxCard }).card
}

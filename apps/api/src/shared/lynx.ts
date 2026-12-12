// GENERATED from packages/shared/src/lynx.ts by scripts/shared-sync.mjs.
// Do not edit: change the original and run `pnpm shared:sync`.

import { z } from "zod"

/**
 * Chats with Lynx (chunk 7.1, ADR 0015): the input apps/api accepts and the
 * events it streams back. Limits match supabase/migrations/*_lynx_chats.sql.
 * This file must not import other files (KL-19).
 */

/** Longest message a person can send. */
export const LYNX_MESSAGE_MAX = 2000
/** Longest chat title. */
export const LYNX_TITLE_MAX = 80
/** A new chat is named after its first message, cut to this length. */
export const LYNX_TITLE_FROM_MESSAGE = 60

/** A path inside the app, such as /app/opportunities (where the person is). */
const AppPath = z
  .string()
  .max(200)
  .regex(/^\/[A-Za-z0-9/_-]*$/)

export const LynxMessageInput = z.object({
  /** The chat to continue; without it, a new chat is started. */
  chatId: z.uuid().optional(),
  content: z.string().trim().min(1).max(LYNX_MESSAGE_MAX),
  page: AppPath.optional(),
})
export type LynxMessageInput = z.infer<typeof LynxMessageInput>

export const LynxChatTitleInput = z.object({
  title: z.string().trim().min(1).max(LYNX_TITLE_MAX),
})

/** A new chat's title: the first message on one line, cut at a word. */
export function chatTitleFrom(content: string): string {
  const line = content.replace(/\s+/g, " ").trim()
  if (line.length <= LYNX_TITLE_FROM_MESSAGE) return line || "New chat"
  const cut = line.slice(0, LYNX_TITLE_FROM_MESSAGE)
  const space = cut.lastIndexOf(" ")
  return `${(space > 20 ? cut.slice(0, space) : cut).replace(/[\s,.;:!?-]+$/, "")}…`
}

export type LynxChat = {
  id: string
  title: string
  createdAt: string
  lastMessageAt: string
}

export type LynxMessage = {
  id: string
  role: "user" | "assistant"
  content: string
  /** Things Lynx did in a reply (from 7.2). */
  cards: unknown[]
  createdAt: string
}

/** Messages a person may send in 24 hours, and how many they sent. */
export type LynxLimit = { used: number; max: number }

/**
 * What POST /lynx/messages streams, one JSON object per line: `start` once the
 * message is saved, `text` as Lynx writes, then `done` with the saved reply,
 * or `error` (the message is then removed, and a new chat with it).
 */
export type LynxStreamEvent =
  | { type: "start"; chat: LynxChat; message: LynxMessage; newChat: boolean }
  | { type: "text"; delta: string }
  | { type: "done"; message: LynxMessage; limit: LynxLimit }
  | { type: "error"; error: string }

/**
 * Reads newline-delimited JSON from a response body, one value per line (the
 * chat stream between services: services/ai -> apps/api -> the browser).
 */
export async function* readNdjson(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let newline = buffer.indexOf("\n")
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (line) yield JSON.parse(line)
        newline = buffer.indexOf("\n")
      }
    }
    const rest = (buffer + decoder.decode()).trim()
    if (rest) yield JSON.parse(rest)
  } finally {
    await reader.cancel().catch(() => {})
  }
}

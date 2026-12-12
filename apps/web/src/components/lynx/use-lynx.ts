"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import type {
  LynxCard,
  LynxCardAction,
  LynxChat,
  LynxLimit,
  LynxMessage,
  LynxStreamEvent,
} from "@lynx/shared/lynx"

import {
  actOnCard,
  deleteChat,
  getChat,
  listChats,
  LynxApiError,
  renameChat,
  sendMessage,
} from "@/lib/lynx/client"
import type { LynxArea } from "@/lib/lynx/areas"

export type LynxState = {
  /** The person's chats, newest first; null until loaded. */
  chats: LynxChat[] | null
  limit: LynxLimit | null
  /** The open chat; null for a new one (created by its first message). */
  chatId: string | null
  messages: LynxMessage[]
  /** loading: opening a chat; thinking: waiting for Lynx; writing: text arriving. */
  status: "idle" | "loading" | "thinking" | "writing"
  /** Lynx's reply while it streams. */
  reply: string
  /** What Lynx did so far in the reply that is streaming (7.2). */
  cards: LynxCard[]
  /** What a tool is doing while Lynx waits for it: "Reading your CV". */
  activity: string | null
  /** Why the last action failed: "daily_limit", "chat_full", "ai_failed", "load_failed"... */
  error: string | null
}

const INITIAL: LynxState = {
  chats: null,
  limit: null,
  chatId: null,
  messages: [],
  status: "idle",
  reply: "",
  cards: [],
  activity: null,
  error: null,
}

type Started = Extract<LynxStreamEvent, { type: "start" }>

function toTop(chats: LynxChat[] | null, id: string, at: string): LynxChat[] | null {
  const chat = chats?.find((c) => c.id === id)
  if (!chats || !chat) return chats
  return [{ ...chat, lastMessageAt: at }, ...chats.filter((c) => c.id !== id)]
}

/**
 * Lynx's chats for the panel and Lynx's page: the list, the open chat,
 * sending a message with the reply streaming in (7.1), and acting on what a
 * reply's cards show (7.2).
 */
export function useLynx(area: LynxArea) {
  const [state, setState] = useState<LynxState>(INITIAL)
  const current = useRef(state)
  const busy = useRef(false)
  useEffect(() => {
    current.current = state
  }, [state])

  const openChat = useCallback(
    async (chatId: string | null) => {
      if (busy.current) return
      if (!chatId) {
        setState((s) => ({ ...s, chatId: null, messages: [], status: "idle", error: null }))
        return
      }
      setState((s) => ({ ...s, chatId, messages: [], status: "loading", error: null }))
      try {
        const { messages } = await getChat(area, chatId)
        setState((s) => (s.chatId === chatId ? { ...s, messages, status: "idle" } : s))
      } catch {
        setState((s) => (s.chatId === chatId ? { ...s, status: "idle", error: "load_failed" } : s))
      }
    },
    [area]
  )

  /** Loads the list and opens `preferred` if it is one of them, else the newest chat. */
  const load = useCallback(
    async (preferred?: string | null) => {
      try {
        const { chats, limit } = await listChats(area)
        setState((s) => ({ ...s, chats, limit }))
        const chosen =
          preferred === null
            ? null
            : (chats.find((c) => c.id === preferred)?.id ?? chats[0]?.id ?? null)
        await openChat(chosen)
      } catch {
        setState((s) => ({ ...s, chats: s.chats ?? [], error: "load_failed" }))
      }
    },
    [area, openChat]
  )

  /** Sends a message; false when Lynx couldn't answer (the text should go back in the box). */
  const send = useCallback(
    async (content: string, page?: string): Promise<boolean> => {
      if (busy.current) return false
      busy.current = true
      const pendingId = `pending-${Date.now()}`
      const chatId = current.current.chatId
      let started: Started | null = null
      setState((s) => ({
        ...s,
        error: null,
        status: "thinking",
        reply: "",
        cards: [],
        activity: null,
        messages: [
          ...s.messages,
          { id: pendingId, role: "user", content, cards: [], createdAt: new Date().toISOString() },
        ],
      }))
      try {
        for await (const event of sendMessage(area, {
          chatId: chatId ?? undefined,
          content,
          page,
        })) {
          if (event.type === "start") {
            const start: Started = event
            started = start
            setState((s) => ({
              ...s,
              chatId: start.chat.id,
              messages: s.messages.map((m) => (m.id === pendingId ? start.message : m)),
              chats: start.newChat ? [start.chat, ...(s.chats ?? [])] : s.chats,
            }))
          } else if (event.type === "text") {
            const delta = event.delta
            setState((s) => ({ ...s, status: "writing", activity: null, reply: s.reply + delta }))
          } else if (event.type === "status") {
            const label = event.label
            setState((s) => ({ ...s, status: "thinking", activity: label }))
          } else if (event.type === "card") {
            const card = event.card
            setState((s) => ({ ...s, activity: null, cards: [...s.cards, card] }))
          } else if (event.type === "done") {
            const { message, limit } = event
            setState((s) => ({
              ...s,
              status: "idle",
              reply: "",
              cards: [],
              activity: null,
              messages: [...s.messages, message],
              limit,
              chats: s.chatId ? toTop(s.chats, s.chatId, message.createdAt) : s.chats,
            }))
            return true
          } else {
            throw new LynxApiError(event.error)
          }
        }
        throw new LynxApiError("ai_failed")
      } catch (error) {
        const code = error instanceof LynxApiError ? error.code : "ai_failed"
        const start = started as Started | null
        setState((s) => ({
          ...s,
          status: "idle",
          reply: "",
          cards: [],
          activity: null,
          error: code,
          messages: s.messages.filter((m) => m.id !== pendingId && m.id !== start?.message.id),
          chats: start?.newChat ? (s.chats ?? []).filter((c) => c.id !== start.chat.id) : s.chats,
          chatId: start?.newChat ? null : s.chatId,
          limit: code === "daily_limit" && s.limit ? { ...s.limit, used: s.limit.max } : s.limit,
        }))
        return false
      } finally {
        busy.current = false
      }
    },
    [area]
  )

  const rename = useCallback(
    async (id: string, title: string): Promise<boolean> => {
      try {
        const chat = await renameChat(area, id, title)
        setState((s) => ({
          ...s,
          chats: (s.chats ?? []).map((c) => (c.id === id ? chat : c)),
        }))
        return true
      } catch {
        return false
      }
    },
    [area]
  )

  const remove = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        await deleteChat(area, id)
      } catch {
        return false
      }
      setState((s) => ({
        ...s,
        chats: (s.chats ?? []).filter((c) => c.id !== id),
        ...(s.chatId === id ? { chatId: null, messages: [], error: null } : {}),
      }))
      return true
    },
    [area]
  )

  /**
   * Acts on a card of a saved reply; null when it worked, else the API's
   * reason ("cv_changed", "already_done", ...) for the card to explain.
   */
  const act = useCallback(
    async (
      messageId: string,
      index: number,
      action: LynxCardAction["action"]
    ): Promise<string | null> => {
      try {
        const card = await actOnCard(area, messageId, index, action)
        setState((s) => ({
          ...s,
          messages: s.messages.map((m) =>
            m.id === messageId
              ? { ...m, cards: m.cards.map((c, i) => (i === index ? card : c)) }
              : m
          ),
        }))
        return null
      } catch (error) {
        return error instanceof LynxApiError ? error.code : "failed"
      }
    },
    [area]
  )

  const clearError = useCallback(() => setState((s) => ({ ...s, error: null })), [])

  return { area, state, load, openChat, send, rename, remove, act, clearError }
}

export type Lynx = ReturnType<typeof useLynx>

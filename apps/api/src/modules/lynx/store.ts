import type { SupabaseClient } from "@supabase/supabase-js"

export type ChatArea = "candidate" | "recruiter"

export type ChatRow = {
  id: string
  user_id: string
  area: ChatArea
  title: string
  created_at: string
  last_message_at: string
}

export type MessageRow = {
  id: string
  chat_id: string
  role: "user" | "assistant"
  content: string
  cards: unknown[]
  created_at: string
}

/**
 * Lynx's chats (7.1, ADR 0015). Uses the admin client: people may only read
 * their own chats in the database, so every method here is given the owner and
 * filters by it; the routes pass the signed-in user.
 */
export interface LynxStore {
  /** The first word of the person's name, for Lynx to greet them. */
  firstName(userId: string): Promise<string | null>
  /** Newest first. */
  listChats(userId: string, area: ChatArea): Promise<ChatRow[]>
  countChats(userId: string, area: ChatArea): Promise<number>
  getChat(userId: string, area: ChatArea, chatId: string): Promise<ChatRow | null>
  createChat(userId: string, area: ChatArea, title: string): Promise<ChatRow>
  renameChat(userId: string, area: ChatArea, chatId: string, title: string): Promise<ChatRow | null>
  deleteChat(userId: string, area: ChatArea, chatId: string): Promise<boolean>
  /** The chat's last `limit` messages, oldest first. */
  listMessages(userId: string, chatId: string, limit: number): Promise<MessageRow[]>
  countMessages(userId: string, chatId: string): Promise<number>
  addMessage(
    userId: string,
    chatId: string,
    role: MessageRow["role"],
    content: string,
    cards?: unknown[]
  ): Promise<MessageRow>
  deleteMessage(userId: string, messageId: string): Promise<void>
  /** One of the person's messages in a chat of this area; null if there is none. */
  getMessage(userId: string, area: ChatArea, messageId: string): Promise<MessageRow | null>
  /** Replaces a message's cards (a card was undone or applied, 7.2). */
  updateCards(userId: string, messageId: string, cards: unknown[]): Promise<void>
  /** Every chat with its messages, for "Download my data". */
  exportChats(userId: string): Promise<(ChatRow & { messages: MessageRow[] })[]>
}

const CHAT_COLUMNS = "id, user_id, area, title, created_at, last_message_at"
const MESSAGE_COLUMNS = "id, chat_id, role, content, cards, created_at"

/** Most chats listed (and kept: the routes refuse a new one past it). */
export const MAX_CHATS = 200

export function createSupabaseLynxStore(db: SupabaseClient): LynxStore {
  const store: LynxStore = {
    async firstName(userId) {
      const { data, error } = await db
        .from("profiles")
        .select("full_name")
        .eq("id", userId)
        .maybeSingle()
      if (error) throw error
      const name = (data?.full_name as string | null | undefined)?.trim()
      return name ? (name.split(/\s+/)[0] ?? null) : null
    },

    async listChats(userId, area) {
      const { data, error } = await db
        .from("lynx_chats")
        .select(CHAT_COLUMNS)
        .eq("user_id", userId)
        .eq("area", area)
        .order("last_message_at", { ascending: false })
        .limit(MAX_CHATS)
      if (error) throw error
      return (data ?? []) as ChatRow[]
    },

    async countChats(userId, area) {
      const { count, error } = await db
        .from("lynx_chats")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("area", area)
      if (error) throw error
      return count ?? 0
    },

    async getChat(userId, area, chatId) {
      const { data, error } = await db
        .from("lynx_chats")
        .select(CHAT_COLUMNS)
        .eq("id", chatId)
        .eq("user_id", userId)
        .eq("area", area)
        .maybeSingle()
      if (error) throw error
      return (data as ChatRow | null) ?? null
    },

    async createChat(userId, area, title) {
      const { data, error } = await db
        .from("lynx_chats")
        .insert({ user_id: userId, area, title })
        .select(CHAT_COLUMNS)
        .single()
      if (error) throw error
      return data as ChatRow
    },

    async renameChat(userId, area, chatId, title) {
      const { data, error } = await db
        .from("lynx_chats")
        .update({ title })
        .eq("id", chatId)
        .eq("user_id", userId)
        .eq("area", area)
        .select(CHAT_COLUMNS)
        .maybeSingle()
      if (error) throw error
      return (data as ChatRow | null) ?? null
    },

    async deleteChat(userId, area, chatId) {
      const { data, error } = await db
        .from("lynx_chats")
        .delete()
        .eq("id", chatId)
        .eq("user_id", userId)
        .eq("area", area)
        .select("id")
      if (error) throw error
      return (data ?? []).length > 0
    },

    async listMessages(userId, chatId, limit) {
      const { data, error } = await db
        .from("lynx_messages")
        .select(MESSAGE_COLUMNS)
        .eq("chat_id", chatId)
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit)
      if (error) throw error
      return ((data ?? []) as MessageRow[]).reverse()
    },

    async countMessages(userId, chatId) {
      const { count, error } = await db
        .from("lynx_messages")
        .select("id", { count: "exact", head: true })
        .eq("chat_id", chatId)
        .eq("user_id", userId)
      if (error) throw error
      return count ?? 0
    },

    async addMessage(userId, chatId, role, content, cards = []) {
      const { data, error } = await db
        .from("lynx_messages")
        .insert({ chat_id: chatId, user_id: userId, role, content, cards })
        .select(MESSAGE_COLUMNS)
        .single()
      if (error) throw error
      return data as MessageRow
    },

    async deleteMessage(userId, messageId) {
      const { error } = await db
        .from("lynx_messages")
        .delete()
        .eq("id", messageId)
        .eq("user_id", userId)
      if (error) throw error
    },

    async getMessage(userId, area, messageId) {
      const { data, error } = await db
        .from("lynx_messages")
        .select(MESSAGE_COLUMNS)
        .eq("id", messageId)
        .eq("user_id", userId)
        .maybeSingle()
      if (error) throw error
      const message = data as MessageRow | null
      if (!message || !(await store.getChat(userId, area, message.chat_id))) return null
      return message
    },

    async updateCards(userId, messageId, cards) {
      const { error } = await db
        .from("lynx_messages")
        .update({ cards })
        .eq("id", messageId)
        .eq("user_id", userId)
      if (error) throw error
    },

    async exportChats(userId) {
      const { data, error } = await db
        .from("lynx_chats")
        .select(`${CHAT_COLUMNS}, messages:lynx_messages(${MESSAGE_COLUMNS})`)
        .eq("user_id", userId)
        .order("created_at", { ascending: true })
      if (error) throw error
      return ((data ?? []) as (ChatRow & { messages: MessageRow[] })[]).map((chat) => ({
        ...chat,
        messages: [...chat.messages].sort((a, b) => a.created_at.localeCompare(b.created_at)),
      }))
    },
  }
  return store
}

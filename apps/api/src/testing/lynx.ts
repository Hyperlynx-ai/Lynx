/**
 * In-memory Lynx chats for tests (7.1): the same ownership rules as the
 * Supabase store. Never imported by app code.
 */
import type { ChatRow, LynxStore, MessageRow } from "../modules/lynx/store.js"

export function memoryLynx(names: Record<string, string> = {}) {
  const chats: ChatRow[] = []
  const messages: (MessageRow & { user_id: string })[] = []
  let n = 0
  const uuid = () => `00000000-0000-4000-a000-${String(++n).padStart(12, "0")}`
  const now = () => new Date(Date.UTC(2026, 11, 11, 9, 0, n)).toISOString()

  const store: LynxStore = {
    async firstName(userId) {
      return names[userId]?.split(/\s+/)[0] ?? null
    },
    async listChats(userId, area) {
      return chats
        .filter((c) => c.user_id === userId && c.area === area)
        .sort((a, b) => b.last_message_at.localeCompare(a.last_message_at))
    },
    async countChats(userId, area) {
      return chats.filter((c) => c.user_id === userId && c.area === area).length
    },
    async getChat(userId, area, chatId) {
      return chats.find((c) => c.id === chatId && c.user_id === userId && c.area === area) ?? null
    },
    async createChat(userId, area, title) {
      const at = now()
      const row: ChatRow = {
        id: uuid(),
        user_id: userId,
        area,
        title,
        created_at: at,
        last_message_at: at,
      }
      chats.push(row)
      return row
    },
    async renameChat(userId, area, chatId, title) {
      const chat = await store.getChat(userId, area, chatId)
      if (chat) chat.title = title
      return chat
    },
    async deleteChat(userId, area, chatId) {
      const i = chats.findIndex((c) => c.id === chatId && c.user_id === userId && c.area === area)
      if (i < 0) return false
      chats.splice(i, 1)
      for (let m = messages.length - 1; m >= 0; m--) {
        if (messages[m]!.chat_id === chatId) messages.splice(m, 1)
      }
      return true
    },
    async listMessages(userId, chatId, limit) {
      return messages
        .filter((m) => m.chat_id === chatId && m.user_id === userId)
        .slice(-limit)
        .map(({ user_id: _, ...m }) => m)
    },
    async countMessages(userId, chatId) {
      return messages.filter((m) => m.chat_id === chatId && m.user_id === userId).length
    },
    async addMessage(userId, chatId, role, content, cards = []) {
      const chat = chats.find((c) => c.id === chatId && c.user_id === userId)
      if (!chat) throw Object.assign(new Error("foreign key"), { code: "23503" })
      const row = {
        id: uuid(),
        chat_id: chatId,
        user_id: userId,
        role,
        content,
        cards,
        created_at: now(),
      }
      messages.push(row)
      chat.last_message_at = row.created_at
      const { user_id: _, ...message } = row
      return message
    },
    async deleteMessage(userId, messageId) {
      const i = messages.findIndex((m) => m.id === messageId && m.user_id === userId)
      if (i >= 0) messages.splice(i, 1)
    },
    async getMessage(userId, area, messageId) {
      const message = messages.find((m) => m.id === messageId && m.user_id === userId)
      const chat = message && chats.find((c) => c.id === message.chat_id && c.area === area)
      if (!message || !chat) return null
      const { user_id: _, ...row } = message
      return row
    },
    async updateCards(userId, messageId, cards) {
      const message = messages.find((m) => m.id === messageId && m.user_id === userId)
      if (message) message.cards = cards
    },
    async exportChats(userId) {
      return chats
        .filter((c) => c.user_id === userId)
        .map((chat) => ({
          ...chat,
          messages: messages.filter((m) => m.chat_id === chat.id).map(({ user_id: _, ...m }) => m),
        }))
    },
  }
  return { chats, messages, store }
}

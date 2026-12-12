import { PassThrough } from "node:stream"

import type { FastifyReply, preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import {
  chatTitleFrom,
  type LynxCard,
  LynxCardAction,
  LynxChatTitleInput,
  LynxMessageInput,
  type LynxStreamEvent,
} from "../../shared/lynx.js"
import { AiError, type AiClient, type AiStreamEvent, type AiToolCall } from "../ai/client.js"
import { dailyCapFor } from "../ai/caps.js"
import { cardsAsText, type LynxArea, type LynxSession } from "./area.js"
import { type ChatRow, type LynxStore, MAX_CHATS, type MessageRow } from "./store.js"

/** The AI task behind the chat; its daily cap is the person's message limit. */
export const CHAT_TASK = "lynx_chat"
/** Messages Lynx sees: the new one and the 19 before it. */
export const HISTORY_MESSAGES = 20
/** A chat holds this many messages; then the person starts a new one. */
export const MAX_MESSAGES_PER_CHAT = 200
/**
 * Rounds of tools in one reply (services/ai allows 4 steps). Rounds after the
 * first are logged as their own task, so a message counts once in the cap.
 */
export const MAX_TOOL_ROUNDS = 3
export const STEP_TASK = "lynx_chat_step"
/** The reply's text when Lynx did something but wrote nothing. */
const ONLY_CARDS = "Here's what I did."

const ErrorResponse = z.object({ error: z.string() })

const Chat = z.object({
  id: z.string(),
  title: z.string(),
  createdAt: z.string(),
  lastMessageAt: z.string(),
})

const Message = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  cards: z.array(z.unknown()),
  createdAt: z.string(),
})

const Limit = z.object({ used: z.number().int(), max: z.number().int() })

export const toChat = (row: ChatRow): z.infer<typeof Chat> => ({
  id: row.id,
  title: row.title,
  createdAt: row.created_at,
  lastMessageAt: row.last_message_at,
})

export const toMessage = (row: MessageRow) => ({
  id: row.id,
  role: row.role,
  content: row.content,
  // Written only by this API (tools.ts), in the shape of LynxCard.
  cards: row.cards as LynxCard[],
  createdAt: row.created_at,
})

type LynxRoutesOptions = {
  requireUser: preHandlerHookHandler
  /** Lets only the area's role in. */
  requireRole: preHandlerHookHandler
  lynxStore: LynxStore | undefined
  aiClient: AiClient | undefined
  /** Who this Lynx talks to: candidates (candidate.ts) or recruiters (recruiter.ts). */
  area: LynxArea
}

/**
 * Chats with Lynx (7.1-7.4, ADR 0015): a person's chats, renaming and
 * deleting them, sending a message (Lynx's reply streams back, with its
 * tools run here as the person), and acting on what a card shows. Registered
 * once for candidates (/lynx/...) and once for recruiters
 * (/recruiter/lynx/...), each with its own area.
 */
export const lynxRoutes: FastifyPluginAsyncZod<LynxRoutesOptions> = async (app, options) => {
  const { lynxStore, aiClient, area } = options
  const preHandler = [options.requireUser, options.requireRole]
  const doc = { tags: ["lynx"], security: [{ bearer: [] }] }

  function storeOr503(reply: FastifyReply) {
    if (!lynxStore) void reply.code(503).send({ error: "database_not_configured" })
    return lynxStore
  }

  /** A message as the person sees it, its cards filled in by the area. */
  async function show(row: MessageRow, session: LynxSession | null) {
    const message = toMessage(row)
    if (!session || !message.cards.length) return message
    return { ...message, cards: await session.show(message.cards) }
  }

  async function limitFor(userId: string) {
    return {
      used: aiClient ? await aiClient.usedToday(userId, CHAT_TASK) : 0,
      max: dailyCapFor(CHAT_TASK),
    }
  }

  app.get(
    "/lynx/chats",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "The person's chats with Lynx, newest first, and today's message limit",
        response: {
          200: z.object({ chats: z.array(Chat), limit: Limit }),
          403: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const store = storeOr503(reply)
      if (!store) return reply
      const userId = request.user!.id
      const [chats, limit] = await Promise.all([
        store.listChats(userId, area.name),
        limitFor(userId),
      ])
      return { chats: chats.map(toChat), limit }
    }
  )

  app.get(
    "/lynx/chats/:id",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "One chat with its messages, oldest first",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({ chat: Chat, messages: z.array(Message) }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const store = storeOr503(reply)
      if (!store) return reply
      const userId = request.user!.id
      const chat = await store.getChat(userId, area.name, request.params.id)
      if (!chat) return reply.code(404).send({ error: "not_found" })
      const rows = await store.listMessages(userId, chat.id, MAX_MESSAGES_PER_CHAT)
      const session = area.session(request)
      return { chat: toChat(chat), messages: await Promise.all(rows.map((m) => show(m, session))) }
    }
  )

  app.patch(
    "/lynx/chats/:id",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Rename a chat",
        params: z.object({ id: z.uuid() }),
        body: LynxChatTitleInput,
        response: { 200: Chat, 403: ErrorResponse, 404: ErrorResponse, 503: ErrorResponse },
      },
    },
    async (request, reply) => {
      const store = storeOr503(reply)
      if (!store) return reply
      const chat = await store.renameChat(
        request.user!.id,
        area.name,
        request.params.id,
        request.body.title
      )
      if (!chat) return reply.code(404).send({ error: "not_found" })
      return toChat(chat)
    }
  )

  app.delete(
    "/lynx/chats/:id",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Delete a chat and its messages",
        params: z.object({ id: z.uuid() }),
        response: { 204: z.null(), 403: ErrorResponse, 404: ErrorResponse, 503: ErrorResponse },
      },
    },
    async (request, reply) => {
      const store = storeOr503(reply)
      if (!store) return reply
      if (!(await store.deleteChat(request.user!.id, area.name, request.params.id))) {
        return reply.code(404).send({ error: "not_found" })
      }
      return reply.code(204).send(null)
    }
  )

  app.post(
    "/lynx/messages",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Send Lynx a message; streams the reply (AI task lynx_chat)",
        description:
          "Answers application/x-ndjson, one event per line: `start` (the saved message " +
          "and its chat), `text` (Lynx's words as they arrive), `status` (a tool is " +
          "running) and `card` (what it did), then `done` (the saved reply and the day's " +
          "limit) or `error` (the message, and a chat it started, are removed, unless a " +
          "tool already acted). Refusals before Lynx starts are JSON errors.",
        body: LynxMessageInput,
        response: {
          200: z.string().describe("newline-delimited JSON events"),
          400: ErrorResponse,
          403: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          429: ErrorResponse,
          502: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const store = storeOr503(reply)
      if (!store) return reply
      const session = area.session(request)
      if (!session) return reply.code(503).send({ error: "database_not_configured" })
      if (!aiClient) return reply.code(503).send({ error: "ai_not_configured" })
      const userId = request.user!.id
      const { chatId, content, page } = request.body

      let chat: ChatRow | null = null
      if (chatId) {
        chat = await store.getChat(userId, area.name, chatId)
        if (!chat) return reply.code(404).send({ error: "not_found" })
        if ((await store.countMessages(userId, chat.id)) >= MAX_MESSAGES_PER_CHAT) {
          return reply.code(409).send({ error: "chat_full" })
        }
      } else if ((await store.countChats(userId, area.name)) >= MAX_CHATS) {
        return reply.code(409).send({ error: "too_many_chats" })
      }

      const [earlier, context] = await Promise.all([
        chat ? store.listMessages(userId, chat.id, HISTORY_MESSAGES - 1) : [],
        store.firstName(userId).then((firstName) => session.context({ firstName, page })),
      ])
      // Lynx's earlier replies carry what their cards showed (job ids, facts).
      const said = await Promise.all(earlier.map((m) => show(m, session)))
      const messages = [
        ...said
          .filter((m) => m.content.trim())
          .map((m) => ({
            role: m.role,
            content:
              m.role === "assistant" && m.cards.length
                ? `${m.content}\n\n${cardsAsText(m.cards)}`
                : m.content,
          })),
        { role: "user" as const, content },
      ]

      // Waits for Lynx's first word: a refusal (cap, AI down) leaves nothing behind.
      let events: AsyncGenerator<AiStreamEvent, void>
      try {
        events = await aiClient.stream(CHAT_TASK, area.path, { context, messages }, userId)
      } catch (error) {
        if (!(error instanceof AiError)) throw error
        if (error.code === "capped") return reply.code(429).send({ error: "daily_limit" })
        if (error.code === "not_configured") {
          return reply.code(503).send({ error: "ai_not_configured" })
        }
        return reply.code(502).send({ error: "ai_failed" })
      }

      const newChat = !chat
      const thread = chat ?? (await store.createChat(userId, area.name, chatTitleFrom(content)))
      const question = await store.addMessage(userId, thread.id, "user", content)

      const out = new PassThrough()
      const send = (event: LynxStreamEvent) => out.write(`${JSON.stringify(event)}\n`)
      void reply
        .header("Content-Type", "application/x-ndjson; charset=utf-8")
        .header("Cache-Control", "no-cache, no-transform")
        .header("X-Accel-Buffering", "no")
        // A stream is sent as is (Fastify skips the response schema for streams).
        .send(out as unknown as string)

      // Lynx keeps writing if the person closes the page: the reply is saved
      // and shows next time they open the chat.
      void (async () => {
        send({ type: "start", chat: toChat(thread), message: toMessage(question), newChat })
        let text = ""
        const cards: LynxCard[] = []
        const finish = async (reply: string) => {
          const answer = await store.addMessage(userId, thread.id, "assistant", reply, cards)
          send({
            type: "done",
            message: await show(answer, session),
            limit: await limitFor(userId),
          })
        }
        try {
          const steps: { text: string; calls: AiToolCall[]; results: unknown[] }[] = []
          let stream = events
          for (let round = 0; ; round++) {
            let roundText = ""
            let calls: AiToolCall[] | null = null
            for await (const event of stream) {
              if (event.type === "tool_calls") {
                calls = event.calls
                continue
              }
              // A later round's words start a new paragraph.
              if (!roundText && text.trim()) send({ type: "text", delta: "\n\n" })
              roundText += event.delta
              send(event)
            }
            if (roundText.trim()) text = text.trim() ? `${text.trim()}\n\n${roundText}` : roundText
            if (!calls || round >= MAX_TOOL_ROUNDS) break
            const results = []
            for (const call of calls) {
              const status = session.status(call.name)
              if (status) send({ type: "status", ...status })
              const outcome = await session.run(call, aiClient)
              if (outcome.card) {
                cards.push(outcome.card)
                const [card] = await session.show([outcome.card])
                send({ type: "card", card: card! })
              }
              results.push({ id: call.id, content: outcome.result })
            }
            steps.push({ text: roundText, calls, results })
            stream = await aiClient.stream(
              STEP_TASK,
              area.path,
              { context, messages, steps },
              userId,
              { capped: false }
            )
          }
          if (!text.trim() && !cards.length) throw new AiError("failed", "Lynx's reply was empty")
          await finish(text.trim() || ONLY_CARDS)
        } catch (error) {
          request.log.warn(
            { code: error instanceof AiError ? error.code : "store_failed" },
            "lynx chat reply failed"
          )
          // A tool already acted (a fact saved): keep the reply, so its cards
          // and their Undo stay with the chat.
          const kept =
            cards.length > 0 &&
            (await finish(
              `${text.trim() ? `${text.trim()}\n\n` : ""}I couldn't finish this reply. What I did is below.`
            ).then(
              () => true,
              () => false
            ))
          if (!kept) {
            await store.deleteMessage(userId, question.id).catch(() => {})
            if (newChat) await store.deleteChat(userId, area.name, thread.id).catch(() => {})
            send({ type: "error", error: "ai_failed" })
          }
        } finally {
          out.end()
        }
      })()
      return reply
    }
  )

  app.post(
    "/lynx/messages/:id/cards/:index",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Act on a card of Lynx's reply (7.2, 7.4) and get it back updated",
        description: area.cardActions,
        params: z.object({ id: z.uuid(), index: z.coerce.number().int().min(0).max(50) }),
        body: LynxCardAction,
        response: {
          200: z.object({ card: z.unknown() }),
          403: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          422: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const store = storeOr503(reply)
      if (!store) return reply
      const session = area.session(request)
      if (!session) return reply.code(503).send({ error: "database_not_configured" })
      const userId = request.user!.id
      const message = await store.getMessage(userId, area.name, request.params.id)
      const cards = (message?.cards ?? []) as LynxCard[]
      const card = cards[request.params.index]
      if (!message || message.role !== "assistant" || !card) {
        return reply.code(404).send({ error: "not_found" })
      }
      const acted = await session.act(card, request.body.action)
      if ("error" in acted) return reply.code(acted.status).send({ error: acted.error })
      const [updated] = await session.show([acted.card])
      cards[request.params.index] = acted.card
      await store.updateCards(userId, message.id, cards)
      return { card: updated! }
    }
  )
}

import { PassThrough } from "node:stream"

import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import {
  chatTitleFrom,
  LynxChatTitleInput,
  LynxMessageInput,
  type LynxStreamEvent,
} from "../../shared/lynx.js"
import { AiError, type AiClient, type AiStreamEvent } from "../ai/client.js"
import { dailyCapFor } from "../ai/caps.js"
import type { CandidateStore } from "../candidates/store.js"
import type { FactStore } from "../facts/store.js"
import { candidateContext } from "./context.js"
import { type ChatArea, type ChatRow, type LynxStore, MAX_CHATS, type MessageRow } from "./store.js"

/** The AI task behind the chat; its daily cap is the person's message limit. */
export const CHAT_TASK = "lynx_chat"
/** Messages Lynx sees: the new one and the 19 before it. */
export const HISTORY_MESSAGES = 20
/** A chat holds this many messages; then the person starts a new one. */
export const MAX_MESSAGES_PER_CHAT = 200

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

export const toMessage = (row: MessageRow): z.infer<typeof Message> => ({
  id: row.id,
  role: row.role,
  content: row.content,
  cards: row.cards,
  createdAt: row.created_at,
})

type LynxRoutesOptions = {
  requireUser: preHandlerHookHandler
  requireCandidate: preHandlerHookHandler
  lynxStore: LynxStore | undefined
  candidateStoreFor: (request: FastifyRequest) => CandidateStore | undefined
  factStoreFor: (request: FastifyRequest) => FactStore | undefined
  aiClient: AiClient | undefined
}

/**
 * Chats with Lynx (7.1, ADR 0015): a person's chats, renaming and deleting
 * them, and sending a message, which streams Lynx's reply back.
 */
export const lynxRoutes: FastifyPluginAsyncZod<LynxRoutesOptions> = async (app, options) => {
  const { lynxStore, aiClient } = options
  const preHandler = [options.requireUser, options.requireCandidate]
  const doc = { tags: ["lynx"], security: [{ bearer: [] }] }
  // Candidates for now; recruiters get their own area in 7.4.
  const area: ChatArea = "candidate"

  function storeOr503(reply: FastifyReply) {
    if (!lynxStore) void reply.code(503).send({ error: "database_not_configured" })
    return lynxStore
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
      const [chats, limit] = await Promise.all([store.listChats(userId, area), limitFor(userId)])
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
      const chat = await store.getChat(userId, area, request.params.id)
      if (!chat) return reply.code(404).send({ error: "not_found" })
      const messages = await store.listMessages(userId, chat.id, MAX_MESSAGES_PER_CHAT)
      return { chat: toChat(chat), messages: messages.map(toMessage) }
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
        area,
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
      if (!(await store.deleteChat(request.user!.id, area, request.params.id))) {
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
          "and its chat), `text` (Lynx's words as they arrive), then `done` (the saved " +
          "reply and the day's limit) or `error` (the message, and a chat it started, " +
          "are removed). Refusals before Lynx starts are JSON errors.",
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
      const candidates = options.candidateStoreFor(request)
      const facts = options.factStoreFor(request)
      if (!candidates || !facts) return reply.code(503).send({ error: "database_not_configured" })
      if (!aiClient) return reply.code(503).send({ error: "ai_not_configured" })
      const userId = request.user!.id
      const { chatId, content, page } = request.body

      let chat: ChatRow | null = null
      if (chatId) {
        chat = await store.getChat(userId, area, chatId)
        if (!chat) return reply.code(404).send({ error: "not_found" })
        if ((await store.countMessages(userId, chat.id)) >= MAX_MESSAGES_PER_CHAT) {
          return reply.code(409).send({ error: "chat_full" })
        }
      } else if ((await store.countChats(userId, area)) >= MAX_CHATS) {
        return reply.code(409).send({ error: "too_many_chats" })
      }

      const [earlier, firstName, candidate, factRows] = await Promise.all([
        chat ? store.listMessages(userId, chat.id, HISTORY_MESSAGES - 1) : [],
        store.firstName(userId),
        candidates.get(),
        facts.list(),
      ])
      const messages = [
        ...earlier
          .filter((m) => m.content.trim())
          .map((m) => ({ role: m.role, content: m.content })),
        { role: "user" as const, content },
      ]

      // Waits for Lynx's first word: a refusal (cap, AI down) leaves nothing behind.
      let events: AsyncGenerator<AiStreamEvent, void>
      try {
        events = await aiClient.stream(
          CHAT_TASK,
          "/v1/lynx/chat",
          {
            context: candidateContext({ firstName, candidate, facts: factRows, page }),
            messages,
          },
          userId
        )
      } catch (error) {
        if (!(error instanceof AiError)) throw error
        if (error.code === "capped") return reply.code(429).send({ error: "daily_limit" })
        if (error.code === "not_configured") {
          return reply.code(503).send({ error: "ai_not_configured" })
        }
        return reply.code(502).send({ error: "ai_failed" })
      }

      const newChat = !chat
      const thread = chat ?? (await store.createChat(userId, area, chatTitleFrom(content)))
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
        try {
          for await (const event of events) {
            text += event.delta
            send(event)
          }
          if (!text.trim()) throw new AiError("failed", "Lynx's reply was empty")
          const answer = await store.addMessage(userId, thread.id, "assistant", text.trim())
          send({ type: "done", message: toMessage(answer), limit: await limitFor(userId) })
        } catch (error) {
          request.log.warn(
            { code: error instanceof AiError ? error.code : "store_failed" },
            "lynx chat reply failed"
          )
          await store.deleteMessage(userId, question.id).catch(() => {})
          if (newChat) await store.deleteChat(userId, area, thread.id).catch(() => {})
          send({ type: "error", error: "ai_failed" })
        } finally {
          out.end()
        }
      })()
      return reply
    }
  )
}

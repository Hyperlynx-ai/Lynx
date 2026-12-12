import { PassThrough } from "node:stream"

import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import { CvData } from "../../shared/cv.js"
import { setSection } from "../../shared/cv-edit.js"
import type { FactSource } from "../../shared/facts.js"
import {
  chatTitleFrom,
  isLynxTool,
  type LynxCard,
  LynxCardAction,
  LynxChatTitleInput,
  LynxMessageInput,
  type LynxStreamEvent,
  LYNX_TOOL_STATUS,
} from "../../shared/lynx.js"
import { AiError, type AiClient, type AiStreamEvent, type AiToolCall } from "../ai/client.js"
import { dailyCapFor } from "../ai/caps.js"
import type { CandidateStore } from "../candidates/store.js"
import type { CvStore } from "../cvs/store.js"
import type { FactStore } from "../facts/store.js"
import type { InterviewStore } from "../interviews/store.js"
import type { OpportunityStore } from "../opportunities/store.js"
import { candidateContext } from "./context.js"
import { type ChatArea, type ChatRow, type LynxStore, MAX_CHATS, type MessageRow } from "./store.js"
import { cardsAsText, runTool, type ToolDeps } from "./tools.js"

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

/** A fact's source to restore on Undo; a CV's link is gone after an edit. */
const restoredSource = (source: string): FactSource =>
  source === "chat" || source === "interview" ? source : "candidate"

type LynxRoutesOptions = {
  requireUser: preHandlerHookHandler
  requireCandidate: preHandlerHookHandler
  lynxStore: LynxStore | undefined
  candidateStoreFor: (request: FastifyRequest) => CandidateStore | undefined
  factStoreFor: (request: FastifyRequest) => FactStore | undefined
  opportunityStoreFor: (request: FastifyRequest) => OpportunityStore | undefined
  cvStoreFor: (request: FastifyRequest) => CvStore | undefined
  interviewStore: InterviewStore | undefined
  aiClient: AiClient | undefined
}

/**
 * Chats with Lynx (7.1-7.2, ADR 0015): a person's chats, renaming and
 * deleting them, sending a message (Lynx's reply streams back, with its
 * tools run here as the person), and undoing or applying what a card shows.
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
      // Lynx's earlier replies carry what their cards showed (job ids, facts).
      const messages = [
        ...earlier
          .filter((m) => m.content.trim())
          .map((m) => ({
            role: m.role,
            content:
              m.role === "assistant" && m.cards.length
                ? `${m.content}\n\n${cardsAsText(m.cards as LynxCard[])}`
                : m.content,
          })),
        { role: "user" as const, content },
      ]
      const context = candidateContext({ firstName, candidate, facts: factRows, page })
      const deps: ToolDeps = {
        userId,
        aiClient,
        candidates,
        facts,
        opportunities: options.opportunityStoreFor(request),
        cvs: options.cvStoreFor(request),
        interviews: options.interviewStore,
      }

      // Waits for Lynx's first word: a refusal (cap, AI down) leaves nothing behind.
      let events: AsyncGenerator<AiStreamEvent, void>
      try {
        events = await aiClient.stream(CHAT_TASK, "/v1/lynx/chat", { context, messages }, userId)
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
        const cards: LynxCard[] = []
        const finish = async (reply: string) => {
          const answer = await store.addMessage(userId, thread.id, "assistant", reply, cards)
          send({ type: "done", message: toMessage(answer), limit: await limitFor(userId) })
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
              if (isLynxTool(call.name)) {
                send({ type: "status", tool: call.name, label: LYNX_TOOL_STATUS[call.name] })
              }
              const outcome = await runTool(call, deps)
              if (outcome.card) {
                cards.push(outcome.card)
                send({ type: "card", card: outcome.card })
              }
              results.push({ id: call.id, content: outcome.result })
            }
            steps.push({ text: roundText, calls, results })
            stream = await aiClient.stream(
              STEP_TASK,
              "/v1/lynx/chat",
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
            if (newChat) await store.deleteChat(userId, area, thread.id).catch(() => {})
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
        summary: "Undo a fact Lynx saved or changed, or apply or dismiss a CV edit it drafted",
        description:
          "Acts on one card of Lynx's reply (7.2) and returns it updated. `undo` for a " +
          "saved or changed fact; `apply` (saves the edit as a new CV version, if the CV " +
          "hasn't changed since; else 409 cv_changed) or `dismiss` for a CV edit.",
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
      const facts = options.factStoreFor(request)
      const cvs = options.cvStoreFor(request)
      if (!facts || !cvs) return reply.code(503).send({ error: "database_not_configured" })
      const userId = request.user!.id
      const message = await store.getMessage(userId, area, request.params.id)
      const cards = (message?.cards ?? []) as LynxCard[]
      const card = cards[request.params.index]
      if (!message || message.role !== "assistant" || !card) {
        return reply.code(404).send({ error: "not_found" })
      }
      const { action } = request.body
      let updated: LynxCard
      if ((card.kind === "fact" || card.kind === "fact_changed") && action === "undo") {
        if (card.status !== "saved") return reply.code(409).send({ error: "already_done" })
        // Undo puts back what Lynx changed, never over the person's own later edit.
        const current = (await facts.list()).find((f) => f.id === card.factId)
        const saved = card.kind === "fact" ? card.text : card.after
        if (current && current.text !== saved) {
          return reply.code(409).send({ error: "fact_edited" })
        }
        if (card.kind === "fact") {
          // Deleted on the profile already: nothing left to undo.
          if (current) await facts.remove(card.factId)
        } else {
          if (!current) return reply.code(409).send({ error: "fact_gone" })
          await facts.update(
            card.factId,
            { category: current.category, text: card.before },
            restoredSource(card.beforeSource)
          )
        }
        updated = { ...card, status: "undone" }
      } else if (card.kind === "cv_edit" && (action === "apply" || action === "dismiss")) {
        if (card.status !== "proposed") return reply.code(409).send({ error: "already_done" })
        if (action === "dismiss") {
          updated = { ...card, status: "dismissed" }
        } else {
          const cv = await cvs.getCv(card.cvId)
          const latest = cv?.status === "parsed" ? await cvs.getVersion(cv.id) : null
          if (!latest) return reply.code(404).send({ error: "cv_not_found" })
          if (latest.version !== card.version) return reply.code(409).send({ error: "cv_changed" })
          const data = CvData.parse(setSection(latest.data, card.section, card.after))
          const saved = await cvs.addVersion(latest.cv_id, {
            source: "ai_edit",
            label: `Lynx: ${card.instruction}`.slice(0, 120),
            data,
          })
          updated = { ...card, status: "applied", savedVersion: saved.version }
        }
      } else {
        return reply.code(422).send({ error: "not_allowed" })
      }
      cards[request.params.index] = updated
      await store.updateCards(userId, message.id, cards)
      return { card: updated }
    }
  )
}

import { beforeAll, describe, expect, it, vi } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import {
  CANDIDATE,
  fakeAdmin,
  memoryCandidates,
  memoryDb,
  memoryFacts,
  OTHER,
  RECRUITER,
  testAuth,
} from "../../testing/helpers.js"
import { memoryLynx } from "../../testing/lynx.js"
import type { LynxStreamEvent } from "../../shared/lynx.js"
import { memoryCustomers } from "../../testing/customers.js"
import { memoryIntakes } from "../../testing/intake.js"
import { memoryEmails } from "../../testing/emails.js"
import { AiError, type AiClient, type AiStreamEvent } from "../ai/client.js"
import { HISTORY_MESSAGES } from "./routes.js"

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

type Reply = string[] | "capped" | "failed" | { words: string[]; breakAfter: number }

/** A fake AI client whose stream answers with `reply`, recording what it was sent. */
function fakeAi(reply: Reply = ["Both fit. ", "The UAE has more entry roles."]) {
  let used = 0
  const sent: {
    context: Record<string, unknown>
    messages: { role: string; content: string }[]
  }[] = []
  const stream = vi.fn(async (_task: string, _path: string, body: unknown) => {
    if (reply === "capped") throw new AiError("capped", "cap")
    if (reply === "failed") throw new AiError("failed", "down")
    sent.push(body as (typeof sent)[number])
    used++
    const words = Array.isArray(reply) ? reply : reply.words
    const breakAfter = Array.isArray(reply) ? Infinity : reply.breakAfter
    return (async function* (): AsyncGenerator<AiStreamEvent, void> {
      for (const [i, delta] of words.entries()) {
        if (i === breakAfter) throw new AiError("failed", "stopped")
        yield { type: "text", delta }
      }
    })()
  })
  const client = { usedToday: async () => used, stream } as unknown as AiClient
  return { client, stream, sent }
}

async function setup(ai = fakeAi()) {
  const lynx = memoryLynx({ [CANDIDATE]: "Asha Rao" })
  const candidates = memoryCandidates()
  const facts = memoryFacts()
  const cvs = memoryDb()
  const app = await buildApp(readEnv({ NODE_ENV: "test", AI_SERVICE_URL: "http://ai.test" }), {
    verifyToken: auth.verifyToken,
    supabaseAdmin: fakeAdmin(),
    aiClient: ai.client,
    lynxStore: lynx.store,
    emailStore: memoryEmails().store,
    customerStore: memoryCustomers().store,
    intakeStore: memoryIntakes().store,
    cvStoreFor: (r) => cvs.storeFor(r.user!.id),
    candidateStoreFor: (r) => candidates.storeFor(r.user!.id),
    factStoreFor: (r) => facts.storeFor(r.user!.id),
  })
  return { app, lynx, candidates, facts, ai }
}

function events(body: string): LynxStreamEvent[] {
  return body
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as LynxStreamEvent)
}

async function send(ctx: Awaited<ReturnType<typeof setup>>, payload: object, user = CANDIDATE) {
  return ctx.app.inject({
    method: "POST",
    url: "/lynx/messages",
    headers: await auth.bearer(user),
    payload,
  })
}

describe("Lynx chat (7.1)", () => {
  it("starts a chat named after the first message and streams the reply", async () => {
    const ctx = await setup()
    const res = await send(ctx, { content: "Which country suits a data analyst?" })

    expect(res.statusCode).toBe(200)
    expect(res.headers["content-type"]).toMatch(/application\/x-ndjson/)
    const stream = events(res.body)
    expect(stream[0]).toMatchObject({
      type: "start",
      newChat: true,
      chat: { title: "Which country suits a data analyst?" },
      message: { role: "user", content: "Which country suits a data analyst?" },
    })
    expect(
      stream.filter((e) => e.type === "text").map((e) => e.type === "text" && e.delta)
    ).toEqual(["Both fit. ", "The UAE has more entry roles."])
    expect(stream.at(-1)).toMatchObject({
      type: "done",
      message: { role: "assistant", content: "Both fit. The UAE has more entry roles." },
      limit: { used: 1, max: 20 },
    })
    expect(ctx.lynx.messages.map((m) => m.role)).toEqual(["user", "assistant"])
    await ctx.app.close()
  })

  it("gives Lynx the first name, the profile in words and the facts, never the phone", async () => {
    const ctx = await setup()
    await ctx.candidates.storeFor(CANDIDATE).save({
      target_roles: ["Data Analyst"],
      countries: ["AE", "DE"],
      experience_level: "fresher",
      visa_status: "needs_sponsorship",
      phone: "+910000000000",
    })
    await ctx.facts
      .storeFor(CANDIDATE)
      .add([{ category: "skill", text: "Uses SQL and Power BI", source: "candidate" }])

    await send(ctx, { content: "Hi", page: "/app/opportunities" })

    const sent = ctx.ai.sent[0]!
    expect(sent.context).toMatchObject({
      first_name: "Asha",
      page: "/app/opportunities",
      profile: {
        target_roles: ["Data Analyst"],
        countries: ["United Arab Emirates", "Germany"],
        experience_level: "Fresher (under 1 year)",
        work_authorization: "I'll need a work visa or sponsorship",
      },
      facts: [{ category: "skill", text: "Uses SQL and Power BI" }],
    })
    expect(JSON.stringify(sent)).not.toContain("+910000000000")
    expect(sent.messages).toEqual([{ role: "user", content: "Hi" }])
    await ctx.app.close()
  })

  it("continues a chat with its recent messages", async () => {
    const ctx = await setup()
    const first = events((await send(ctx, { content: "Find me roles in Dubai" })).body)[0]!
    const chatId = first.type === "start" ? first.chat.id : ""
    const res = await send(ctx, { chatId, content: "Data, please" })

    expect(events(res.body)[0]).toMatchObject({ type: "start", newChat: false })
    expect(ctx.ai.sent[1]!.messages).toEqual([
      { role: "user", content: "Find me roles in Dubai" },
      { role: "assistant", content: "Both fit. The UAE has more entry roles." },
      { role: "user", content: "Data, please" },
    ])
    expect(ctx.lynx.chats).toHaveLength(1)

    // Lynx sees at most the last 20 messages.
    for (let i = 0; i < 12; i++) await send(ctx, { chatId, content: `Question ${i}` })
    expect(ctx.ai.sent.at(-1)!.messages).toHaveLength(HISTORY_MESSAGES)
    expect(ctx.ai.sent.at(-1)!.messages.at(-1)).toEqual({ role: "user", content: "Question 11" })
    await ctx.app.close()
  })

  it("refuses over the daily limit, or when Lynx can't start, and saves nothing", async () => {
    const capped = await setup(fakeAi("capped"))
    const res = await send(capped, { content: "Hello" })
    expect(res.statusCode).toBe(429)
    expect(res.json()).toEqual({ error: "daily_limit" })
    expect(capped.lynx.chats).toHaveLength(0)
    await capped.app.close()

    const down = await setup(fakeAi("failed"))
    const failed = await send(down, { content: "Hello" })
    expect(failed.statusCode).toBe(502)
    expect(down.lynx.messages).toHaveLength(0)
    await down.app.close()
  })

  it("removes the message, and the chat it started, when Lynx stops halfway", async () => {
    const ctx = await setup(fakeAi({ words: ["The UAE ", "has more"], breakAfter: 1 }))
    const res = await send(ctx, { content: "Which country?" })

    const stream = events(res.body)
    expect(stream.at(-1)).toEqual({ type: "error", error: "ai_failed" })
    expect(ctx.lynx.chats).toHaveLength(0)
    expect(ctx.lynx.messages).toHaveLength(0)
    await ctx.app.close()
  })

  it("keeps an existing chat when a later reply fails", async () => {
    const ai = fakeAi()
    const ctx = await setup(ai)
    const first = events((await send(ctx, { content: "Hello" })).body)[0]!
    const chatId = first.type === "start" ? first.chat.id : ""
    ai.stream.mockImplementationOnce(async () => {
      throw new AiError("failed", "down")
    })
    const res = await send(ctx, { chatId, content: "And Germany?" })
    expect(res.statusCode).toBe(502)
    expect(ctx.lynx.chats).toHaveLength(1)
    expect(ctx.lynx.messages).toHaveLength(2)
    await ctx.app.close()
  })

  it("lists, opens, renames and deletes the person's own chats only", async () => {
    const ctx = await setup()
    await send(ctx, { content: "First chat" })
    const second = events((await send(ctx, { content: "Second chat" })).body)[0]!
    const chatId = second.type === "start" ? second.chat.id : ""
    const headers = await auth.bearer(CANDIDATE)

    const list = await ctx.app.inject({ url: "/lynx/chats", headers })
    expect(list.json().chats.map((c: { title: string }) => c.title)).toEqual([
      "Second chat",
      "First chat",
    ])
    expect(list.json().limit).toEqual({ used: 2, max: 20 })

    const one = await ctx.app.inject({ url: `/lynx/chats/${chatId}`, headers })
    expect(one.json().messages.map((m: { role: string }) => m.role)).toEqual(["user", "assistant"])

    const other = await auth.bearer(OTHER)
    expect(
      (await ctx.app.inject({ url: `/lynx/chats/${chatId}`, headers: other })).statusCode
    ).toBe(404)
    expect((await send(ctx, { chatId, content: "Not mine" }, OTHER)).statusCode).toBe(404)
    const steal = await ctx.app.inject({
      method: "DELETE",
      url: `/lynx/chats/${chatId}`,
      headers: other,
    })
    expect(steal.statusCode).toBe(404)

    const renamed = await ctx.app.inject({
      method: "PATCH",
      url: `/lynx/chats/${chatId}`,
      headers,
      payload: { title: "  Dubai plan  " },
    })
    expect(renamed.json().title).toBe("Dubai plan")

    const removed = await ctx.app.inject({
      method: "DELETE",
      url: `/lynx/chats/${chatId}`,
      headers,
    })
    expect(removed.statusCode).toBe(204)
    expect(ctx.lynx.chats.map((c) => c.title)).toEqual(["First chat"])
    await ctx.app.close()
  })

  it("checks the input and the role", async () => {
    const ctx = await setup()
    expect((await send(ctx, { content: "   " })).statusCode).toBe(400)
    expect((await send(ctx, { content: "x".repeat(2001) })).statusCode).toBe(400)
    expect((await send(ctx, { content: "Hi", page: "https://example.test" })).statusCode).toBe(400)
    expect((await send(ctx, { content: "Hi" }, RECRUITER)).statusCode).toBe(403)
    expect(ctx.ai.stream).not.toHaveBeenCalled()
    await ctx.app.close()
  })

  it("puts the chats in Download my data", async () => {
    const ctx = await setup()
    await send(ctx, { content: "Which country suits me?" })
    const res = await ctx.app.inject({ url: "/me/export", headers: await auth.bearer(CANDIDATE) })
    expect(res.statusCode).toBe(200)
    expect(res.json().lynxChats).toEqual([
      expect.objectContaining({
        title: "Which country suits me?",
        messages: [
          expect.objectContaining({ from: "you", text: "Which country suits me?" }),
          expect.objectContaining({
            from: "lynx",
            text: "Both fit. The UAE has more entry roles.",
          }),
        ],
      }),
    ])
    await ctx.app.close()
  })
})

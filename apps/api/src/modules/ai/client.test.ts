import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, it, vi } from "vitest"
import { z } from "zod"

import { dailyCapFor } from "./caps.js"
import { AiError, createAiClient } from "./client.js"

const USAGE = {
  task: "ping",
  model: "gemini-test",
  input_tokens: 10,
  output_tokens: 5,
  latency_ms: 42,
  cost_usd: null,
}

/** Fake admin client: records inserted ai_calls rows and returns a usage count. */
function fakeSupabase(usedToday: number) {
  const inserted: Record<string, unknown>[] = []
  const query = {
    eq: () => query,
    in: () => query,
    gte: async () => ({ count: usedToday, error: null }),
  }
  const client = {
    from: () => ({
      insert: async (row: Record<string, unknown>) => {
        inserted.push(row)
        return { error: null }
      },
      select: () => query,
    }),
  }
  return { client: client as unknown as SupabaseClient, inserted }
}

const schema = z.object({ output: z.string() })

describe("AI client", () => {
  it("calls the AI service with the service token and logs usage", async () => {
    const supabase = fakeSupabase(0)
    const fetchImpl = vi.fn(async () =>
      Response.json({ output: "hello", usage: USAGE })
    ) as unknown as typeof fetch
    const ai = createAiClient({
      baseUrl: "http://ai.test/",
      token: "service-token",
      supabaseAdmin: supabase.client,
      fetchImpl,
    })

    const result = await ai.call("ping", "/v1/ping", {}, "user-1", schema)

    expect(result.output).toBe("hello")
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!
    expect(url).toBe("http://ai.test/v1/ping")
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer service-token" })
    expect(supabase.inserted).toEqual([
      expect.objectContaining({
        user_id: "user-1",
        task: "ping",
        status: "ok",
        model: "gemini-test",
        input_tokens: 10,
      }),
    ])
  })

  it("refuses and logs once the daily cap is reached, without calling the AI", async () => {
    const supabase = fakeSupabase(dailyCapFor("ping"))
    const fetchImpl = vi.fn() as unknown as typeof fetch
    const ai = createAiClient({
      baseUrl: "http://ai.test",
      token: "t",
      supabaseAdmin: supabase.client,
      fetchImpl,
    })

    await expect(ai.call("ping", "/v1/ping", {}, "user-1", schema)).rejects.toMatchObject({
      code: "capped",
    })
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(supabase.inserted).toEqual([expect.objectContaining({ status: "capped" })])
  })

  it("logs failures with an error code only", async () => {
    const supabase = fakeSupabase(0)
    const fetchImpl = vi.fn(
      async () => new Response("nope", { status: 502 })
    ) as unknown as typeof fetch
    const ai = createAiClient({
      baseUrl: "http://ai.test",
      token: "t",
      supabaseAdmin: supabase.client,
      fetchImpl,
    })

    await expect(ai.call("ping", "/v1/ping", {}, "user-1", schema)).rejects.toBeInstanceOf(AiError)
    expect(supabase.inserted).toEqual([
      expect.objectContaining({ status: "error", error_code: "http_502" }),
    ])
  })

  it("needs the service token", async () => {
    const ai = createAiClient({
      baseUrl: "http://ai.test",
      token: undefined,
      supabaseAdmin: undefined,
    })
    await expect(ai.call("ping", "/v1/ping", {}, "u", schema)).rejects.toMatchObject({
      code: "not_configured",
    })
  })
})

/** A response whose body arrives in the given pieces (as a stream would). */
function streamed(pieces: string[], status = 200) {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces) controller.enqueue(encoder.encode(piece))
      controller.close()
    },
  })
  return new Response(body, { status, headers: { "Content-Type": "application/x-ndjson" } })
}

describe("AI client streaming (7.1)", () => {
  const chatUsage = { ...USAGE, task: "lynx_chat" }

  it("yields the text, even split across chunks, and logs usage at the end", async () => {
    const supabase = fakeSupabase(0)
    const done = JSON.stringify({ type: "done", usage: chatUsage })
    const fetchImpl = vi.fn(async () =>
      streamed(['{"type":"text","delta":"Hel', 'lo"}\n{"type":"text","delta":" there"}\n', done])
    ) as unknown as typeof fetch
    const ai = createAiClient({
      baseUrl: "http://ai.test",
      token: "t",
      supabaseAdmin: supabase.client,
      fetchImpl,
    })

    const events = await ai.stream("lynx_chat", "/v1/lynx/chat", {}, "user-1")
    const text: string[] = []
    for await (const event of events) if (event.type === "text") text.push(event.delta)

    expect(text.join("")).toBe("Hello there")
    expect(supabase.inserted).toEqual([
      expect.objectContaining({ task: "lynx_chat", status: "ok", model: "gemini-test" }),
    ])
  })

  it("throws and logs an error when the stream stops halfway", async () => {
    const supabase = fakeSupabase(0)
    const fetchImpl = vi.fn(async () =>
      streamed(['{"type":"text","delta":"Hel"}\n', '{"type":"error"}\n'])
    ) as unknown as typeof fetch
    const ai = createAiClient({
      baseUrl: "http://ai.test",
      token: "t",
      supabaseAdmin: supabase.client,
      fetchImpl,
    })

    const events = await ai.stream("lynx_chat", "/v1/lynx/chat", {}, "user-1")
    const read = async () => {
      for await (const _ of events) {
        // drain
      }
    }
    await expect(read()).rejects.toBeInstanceOf(AiError)
    expect(supabase.inserted).toEqual([
      expect.objectContaining({ status: "error", error_code: "stream_broken" }),
    ])
  })

  it("refuses over the cap without calling the service, and reports a failed start", async () => {
    const capped = fakeSupabase(dailyCapFor("lynx_chat"))
    const fetchImpl = vi.fn(async () => streamed([], 502)) as unknown as typeof fetch
    const ai = createAiClient({
      baseUrl: "http://ai.test",
      token: "t",
      supabaseAdmin: capped.client,
      fetchImpl,
    })
    await expect(ai.stream("lynx_chat", "/v1/lynx/chat", {}, "user-1")).rejects.toMatchObject({
      code: "capped",
    })
    expect(fetchImpl).not.toHaveBeenCalled()

    const open = fakeSupabase(0)
    const failing = createAiClient({
      baseUrl: "http://ai.test",
      token: "t",
      supabaseAdmin: open.client,
      fetchImpl,
    })
    await expect(failing.stream("lynx_chat", "/v1/lynx/chat", {}, "user-1")).rejects.toMatchObject({
      code: "failed",
    })
    expect(open.inserted).toEqual([expect.objectContaining({ error_code: "http_502" })])
  })

  it("passes on the tools Lynx called, and skips the cap for a reply's later rounds", async () => {
    const supabase = fakeSupabase(dailyCapFor("lynx_chat"))
    const calls = [{ id: "c1", name: "find_jobs", args: { query: "nurse" } }]
    const lines = [
      JSON.stringify({ type: "tool_calls", calls }),
      JSON.stringify({ type: "done", usage: chatUsage }),
    ]
    const fetchImpl = vi.fn(async () =>
      streamed([lines.join("\n") + "\n"])
    ) as unknown as typeof fetch
    const ai = createAiClient({
      baseUrl: "http://ai.test",
      token: "t",
      supabaseAdmin: supabase.client,
      fetchImpl,
    })

    // Over the cap, yet the round goes ahead: its message was counted already.
    const events = await ai.stream("lynx_chat_step", "/v1/lynx/chat", {}, "user-1", {
      capped: false,
    })
    const seen = []
    for await (const event of events) seen.push(event)

    expect(seen).toEqual([{ type: "tool_calls", calls }])
    expect(supabase.inserted).toEqual([
      expect.objectContaining({ task: "lynx_chat_step", status: "ok" }),
    ])
  })
})

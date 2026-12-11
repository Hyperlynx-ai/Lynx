import type { SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"

import { readNdjson } from "../../shared/lynx.js"
import { dailyCapFor } from "./caps.js"

/** What services/ai reports with every task result (never personal data). */
export const AiUsage = z.object({
  task: z.string(),
  model: z.string(),
  input_tokens: z.number(),
  output_tokens: z.number(),
  latency_ms: z.number(),
  cost_usd: z.number().nullable(),
})
export type AiUsage = z.infer<typeof AiUsage>

const ToolCall = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(40),
  args: z.record(z.string(), z.unknown()),
})
export type AiToolCall = z.infer<typeof ToolCall>

/**
 * One event of a streamed task: text as the model writes it (7.1), or the
 * tools it called, which the caller runs before calling again (7.2).
 */
export type AiStreamEvent =
  { type: "text"; delta: string } | { type: "tool_calls"; calls: AiToolCall[] }

/** What services/ai streams, one JSON object per line. */
const StreamLine = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), delta: z.string() }),
  z.object({ type: z.literal("tool_calls"), calls: z.array(ToolCall).min(1).max(6) }),
  z.object({ type: z.literal("done"), usage: AiUsage }),
  z.object({ type: z.literal("error") }),
])

export class AiError extends Error {
  constructor(
    readonly code: "capped" | "not_configured" | "failed",
    message: string
  ) {
    super(message)
  }
}

export type AiClientOptions = {
  baseUrl: string
  token: string | undefined
  /** Admin client used to log calls and count today's usage. */
  supabaseAdmin: SupabaseClient | undefined
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

/**
 * Calls services/ai for a signed-in user: checks their daily cap for the task,
 * sends the request with the service token, logs the call in ai_calls (AI-07),
 * and returns the parsed result.
 */
export function createAiClient(options: AiClientOptions) {
  const fetchImpl = options.fetchImpl ?? fetch
  // Up to four models per task, each with its own time limit (models.yaml).
  const timeoutMs = options.timeoutMs ?? 200_000
  const base = options.baseUrl.replace(/\/+$/, "")

  async function log(row: {
    user_id: string | null
    task: string
    status: "ok" | "error" | "capped"
    usage?: AiUsage
    error_code?: string
  }) {
    if (!options.supabaseAdmin) return
    await options.supabaseAdmin.from("ai_calls").insert({
      user_id: row.user_id,
      task: row.task,
      status: row.status,
      model: row.usage?.model ?? null,
      input_tokens: row.usage?.input_tokens ?? null,
      output_tokens: row.usage?.output_tokens ?? null,
      latency_ms: row.usage?.latency_ms ?? null,
      cost_usd: row.usage?.cost_usd ?? null,
      error_code: row.error_code ?? null,
    })
  }

  /** How many calls of `task` this user made in the last 24 hours. */
  async function usedToday(userId: string, task: string): Promise<number> {
    if (!options.supabaseAdmin) return 0
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { count, error } = await options.supabaseAdmin
      .from("ai_calls")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("task", task)
      .in("status", ["ok", "error"])
      .gte("created_at", since)
    if (error) throw error
    return count ?? 0
  }

  /** Refuses the call (and logs it) when the user has used today's cap. */
  async function checkCap(task: string, userId: string) {
    if (!options.token) throw new AiError("not_configured", "AI_SERVICE_TOKEN is not set")
    if ((await usedToday(userId, task)) >= dailyCapFor(task)) {
      await log({ user_id: userId, task, status: "capped" })
      throw new AiError("capped", `Daily limit reached for ${task}`)
    }
  }

  return {
    usedToday,

    /**
     * A streamed task (chunk 7.1): checks the cap, sends the request and
     * resolves once services/ai answers, which it does when the model has
     * written its first word (a model that fails before that is a 502, so a
     * refusal here costs the person nothing). The events are the text as it
     * arrives, and the tools it called; the call is logged in ai_calls when
     * the stream ends, and a stream that breaks off throws AiError("failed").
     * `capped: false` skips the cap: for the later rounds of one reply, whose
     * first round was counted (log them under their own task name).
     */
    async stream(
      task: string,
      path: string,
      body: unknown,
      userId: string,
      {
        streamTimeoutMs = 150_000,
        capped = true,
      }: { streamTimeoutMs?: number; capped?: boolean } = {}
    ): Promise<AsyncGenerator<AiStreamEvent, void>> {
      if (capped) await checkCap(task, userId)
      else if (!options.token) throw new AiError("not_configured", "AI_SERVICE_TOKEN is not set")
      let res: Response
      try {
        res = await fetchImpl(`${base}${path}`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${options.token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(streamTimeoutMs),
        })
      } catch {
        await log({ user_id: userId, task, status: "error", error_code: "unreachable" })
        throw new AiError("failed", "The AI service didn't answer")
      }
      if (!res.ok || !res.body) {
        await log({ user_id: userId, task, status: "error", error_code: `http_${res.status}` })
        throw new AiError("failed", `The AI service answered ${res.status}`)
      }
      const lines = readNdjson(res.body)

      return (async function* events() {
        let finished = false
        try {
          for await (const raw of lines) {
            const line = StreamLine.parse(raw)
            if (line.type === "text") {
              yield { type: "text" as const, delta: line.delta }
            } else if (line.type === "tool_calls") {
              yield { type: "tool_calls" as const, calls: line.calls }
            } else if (line.type === "done") {
              finished = true
              await log({ user_id: userId, task, status: "ok", usage: line.usage })
              return
            } else {
              break
            }
          }
        } catch {
          // A broken line or a dropped connection: reported below.
        } finally {
          if (!finished) {
            await log({ user_id: userId, task, status: "error", error_code: "stream_broken" })
          }
        }
        throw new AiError("failed", "The AI service stopped halfway")
      })()
    },

    async call<T extends z.ZodTypeAny>(
      task: string,
      path: string,
      body: unknown,
      userId: string,
      schema: T
    ): Promise<z.infer<T>> {
      await checkCap(task, userId)

      let res: Response
      try {
        res = await fetchImpl(`${base}${path}`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${options.token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch {
        await log({ user_id: userId, task, status: "error", error_code: "unreachable" })
        throw new AiError("failed", "The AI service didn't answer")
      }
      if (!res.ok) {
        await log({ user_id: userId, task, status: "error", error_code: `http_${res.status}` })
        throw new AiError("failed", `The AI service answered ${res.status}`)
      }

      const json = (await res.json()) as { usage?: unknown }
      const usage = AiUsage.safeParse(json.usage)
      await log({
        user_id: userId,
        task,
        status: "ok",
        usage: usage.success ? usage.data : undefined,
      })
      return schema.parse(json)
    },
  }
}

export type AiClient = ReturnType<typeof createAiClient>

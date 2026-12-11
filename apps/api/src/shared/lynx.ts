// GENERATED from packages/shared/src/lynx.ts by scripts/shared-sync.mjs.
// Do not edit: change the original and run `pnpm shared:sync`.

import { z } from "zod"

/**
 * Chats with Lynx (chunks 7.1-7.2, ADR 0015): the input apps/api accepts, the
 * events it streams back, Lynx's tools and the cards they leave. Limits match supabase/migrations/*_lynx_chats.sql.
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

/**
 * Lynx's tools (7.2): the arguments apps/api accepts from the model. The
 * model is told the same rules in services/ai/lynx_ai/lynx_tools.py; both are
 * tested against packages/shared/fixtures/lynx-tools.json. The lists are
 * copied from facts.ts, cv-edit.ts and interviews.ts (this file imports
 * nothing, KL-19); lynx.test.ts checks they still match.
 */
export const LYNX_FACT_CATEGORIES = [
  "summary",
  "experience",
  "education",
  "skill",
  "project",
  "certification",
  "language",
  "achievement",
  "preference",
  "goal",
  "personal",
  "other",
] as const
/** CV sections Lynx may edit from the chat (not the name and contact details). */
export const LYNX_CV_SECTIONS = [
  "summary",
  "experience",
  "education",
  "projects",
  "skills",
  "certifications",
  "languages",
  "achievements",
] as const
export const LYNX_PRACTICE_TRACKS = [
  "behavioral",
  "technical",
  "global_fit",
  "career_coach",
] as const

const optionalText = (max: number) => z.string().trim().max(max).nullish()

export const LynxToolArgs = {
  find_jobs: z.object({
    query: optionalText(100),
    country: optionalText(60),
    kind: z.enum(["jobs", "internships", "scholarships"]).default("jobs"),
    remote_only: z.boolean().default(false),
    limit: z.number().int().min(1).max(8).default(5),
  }),
  get_job: z.object({ job_id: z.uuid() }),
  read_cv: z.object({}),
  suggest_cv_edit: z.object({
    section: z.enum(LYNX_CV_SECTIONS),
    instruction: z.string().trim().min(3).max(300),
  }),
  remember: z.object({
    category: z.enum(LYNX_FACT_CATEGORIES),
    text: z.string().trim().min(1).max(300),
  }),
  correct_fact: z.object({
    fact_id: z.string().regex(/^[0-9a-f]{8}$/),
    text: z.string().trim().min(1).max(300),
  }),
  practice_interview: z.object({ track: z.enum(LYNX_PRACTICE_TRACKS) }),
} as const
export type LynxToolName = keyof typeof LynxToolArgs

export function isLynxTool(name: string): name is LynxToolName {
  return Object.hasOwn(LynxToolArgs, name)
}

/** What the person sees while a tool runs. */
export const LYNX_TOOL_STATUS: Record<LynxToolName, string> = {
  find_jobs: "Looking at your opportunities",
  get_job: "Reading the job",
  read_cv: "Reading your CV",
  suggest_cv_edit: "Drafting the edit",
  remember: "Saving what you told me",
  correct_fact: "Updating what I know",
  practice_interview: "Setting up a practice interview",
}

export type LynxJobItem = {
  id: string
  title: string
  company: string | null
  place: string | null
  reason: string | null
}

/**
 * What Lynx did in a reply, shown under it (skill: Lynx chat). Saved with the
 * message; the person can undo a fact or apply a CV edit from the card.
 */
export type LynxCard =
  | { kind: "jobs"; items: LynxJobItem[] }
  | {
      kind: "fact"
      factId: string
      category: string
      text: string
      status: "saved" | "undone"
    }
  | {
      kind: "fact_changed"
      factId: string
      category: string
      before: string
      /** The fact's source before the change, restored by Undo. */
      beforeSource: string
      after: string
      status: "saved" | "undone"
    }
  | {
      kind: "cv_edit"
      cvId: string
      /** The version the edit was drafted from; Apply needs it to be the latest. */
      version: number
      section: (typeof LYNX_CV_SECTIONS)[number]
      instruction: string
      before: unknown
      after: unknown
      explanation: string
      warnings: string[]
      status: "proposed" | "applied" | "dismissed"
      savedVersion?: number
    }
  | { kind: "interview"; track: (typeof LYNX_PRACTICE_TRACKS)[number]; href: string; left: number }

export const LynxCardAction = z.object({ action: z.enum(["undo", "apply", "dismiss"]) })
export type LynxCardAction = z.infer<typeof LynxCardAction>

export type LynxMessage = {
  id: string
  role: "user" | "assistant"
  content: string
  /** Things Lynx did in a reply (7.2). */
  cards: LynxCard[]
  createdAt: string
}

/** Messages a person may send in 24 hours, and how many they sent. */
export type LynxLimit = { used: number; max: number }

/**
 * What POST /lynx/messages streams, one JSON object per line: `start` once the
 * message is saved, `text` as Lynx writes, `status` while a tool runs and
 * `card` for what it did, then `done` with the saved reply, or `error` (the
 * message is then removed, and a new chat with it).
 */
export type LynxStreamEvent =
  | { type: "start"; chat: LynxChat; message: LynxMessage; newChat: boolean }
  | { type: "text"; delta: string }
  | { type: "status"; tool: LynxToolName; label: string }
  | { type: "card"; card: LynxCard }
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

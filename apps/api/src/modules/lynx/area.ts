/**
 * What differs between Lynx for candidates (candidate.ts) and for recruiters
 * (recruiter.ts): who it talks to, its tools and its cards. The chat itself
 * (routes.ts) is the same.
 */
import type { FastifyRequest } from "fastify"
import type { z } from "zod"

import { CV_SECTIONS } from "../../shared/cv-edit.js"
import type {
  LynxCandidateItem,
  LynxCard,
  LynxCardAction,
  LynxRecruiterToolName,
  LynxToolName,
} from "../../shared/lynx.js"
import type { AiClient, AiToolCall } from "../ai/client.js"
import { shortId } from "./context.js"
import type { ChatArea } from "./store.js"

/** What the model reads next, and maybe a card the person sees under the reply. */
export type ToolOutcome = { result: unknown; card?: LynxCard }

/** An error the model can explain to the person. */
export const refuse = (error: string): ToolOutcome => ({ result: { error } })

/** The card after an action, or why it was refused. */
export type CardOutcome =
  { card: LynxCard } | { status: 403 | 404 | 409 | 422 | 503; error: string }

/** One request's Lynx: the person's own stores, checked by the area. */
export type LynxSession = {
  /** Who Lynx is talking to, as services/ai's endpoint expects it. */
  context(input: { firstName: string | null; page: string | undefined }): Promise<unknown>
  /** The line shown while a tool runs; null when there is no such tool. */
  status(tool: string): { tool: LynxToolName | LynxRecruiterToolName; label: string } | null
  /** Never throws: a refusal or a failure is an error the model can explain. */
  run(call: AiToolCall, aiClient: AiClient): Promise<ToolOutcome>
  /** Stored cards as the person sees them now. */
  show(cards: LynxCard[]): Promise<LynxCard[]>
  act(card: LynxCard, action: LynxCardAction["action"]): Promise<CardOutcome>
}

export type LynxArea = {
  name: ChatArea
  /** The services/ai endpoint that writes the replies. */
  path: string
  /** For the API docs: which action fits which card. */
  cardActions: string
  /** Null when the database isn't configured. */
  session(request: FastifyRequest): LynxSession | null
}

/** Runs a tool with checked arguments; bad ones and failures come back as an error. */
export async function guarded(
  name: string,
  schema: z.ZodType,
  raw: unknown,
  run: (args: unknown) => Promise<ToolOutcome>
): Promise<ToolOutcome> {
  const args = schema.safeParse(raw)
  if (!args.success) {
    // All of them at once: the model sometimes splits one call into two halves,
    // and it has few rounds left to put them together.
    const problems = args.error.issues
      .slice(0, 6)
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    return refuse(
      `Those arguments don't fit ${name} (${problems.join("; ")}). Nothing was done. Call it again with all its arguments together, or ask them for what is missing.`
    )
  }
  try {
    return await run(args.data)
  } catch {
    return refuse(`${name} failed; say so and suggest the page where they can do it.`)
  }
}

/** "Nia C., Frontend Developer, 4.5 years, Dubai, Lynx Verified: react, css". */
const candidateLine = (c: LynxCandidateItem) =>
  [
    c.name,
    c.headline,
    c.yearsExperience === null ? null : `${c.yearsExperience} years`,
    c.location,
    c.verified ? "Lynx Verified" : null,
  ]
    .filter(Boolean)
    .join(", ") + (c.skills.length ? `: ${c.skills.join(", ")}` : "")

/**
 * What a reply's cards said, appended to it in the history Lynx reads next
 * time, so "the second job" or "undo that" still makes sense.
 */
export function cardsAsText(cards: LynxCard[]): string {
  return cards
    .map((card) => {
      switch (card.kind) {
        case "jobs":
          return `[Shown: ${card.items
            .map(
              (item, i) =>
                `${i + 1}. ${item.title}${item.company ? ` at ${item.company}` : ""} (id ${item.id})`
            )
            .join("; ")}]`
        case "fact":
          return `[Saved fact ${shortId(card.factId)}: ${card.text}${card.status === "undone" ? " (they undid it)" : ""}]`
        case "fact_changed":
          return `[Changed fact ${shortId(card.factId)} to: ${card.after}${card.status === "undone" ? " (they undid it)" : ""}]`
        case "cv_edit":
          return `[Drafted a CV edit (${CV_SECTIONS[card.section]}): ${card.status}${card.savedVersion ? `, saved as version ${card.savedVersion}` : ""}]`
        case "interview":
          return `[Offered a ${card.track} practice interview]`
        case "candidates":
          return card.items
            ? `[Searched candidates for "${card.query}", ${card.total} found. Shown: ${card.items
                .map((c, i) => `${i + 1}. ${candidateLine(c)}`)
                .join("; ")}]`
            : `[Searched candidates for "${card.query}"; the results are no longer kept]`
        case "job_draft":
          return `[Drafted a new job, ${card.job.title}: ${card.status === "applied" ? `saved as a draft (id ${card.postingId})` : card.status}]`
        case "job_edit":
          return `[Rewrote the description of ${card.title} (id ${card.postingId}): ${card.status}]`
      }
    })
    .join("\n")
}

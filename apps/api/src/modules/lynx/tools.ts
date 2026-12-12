/**
 * Lynx's tools in the chat (chunk 7.2, ADR 0015). The model asks for them
 * (services/ai/lynx_ai/lynx_tools.py); they run here, with the person's own
 * stores (row-level security) and the usual daily caps. Each returns what the
 * model reads next, and maybe a card the person sees under the reply.
 *
 * A tool never throws: a refusal or a failure becomes an `error` the model
 * can explain ("You haven't uploaded a CV yet").
 */

import { COUNTRIES } from "../../shared/candidate.js"
import { CV_SECTIONS, getSection, sectionText } from "../../shared/cv-edit.js"
import { PRACTICE_PER_DAY } from "../../shared/interviews.js"
import {
  isLynxTool,
  type LynxCard,
  type LynxJobItem,
  LynxToolArgs,
  type LynxToolName,
} from "../../shared/lynx.js"
import { AiError, type AiClient, type AiToolCall } from "../ai/client.js"
import type { CandidateStore } from "../candidates/store.js"
import { proposeEdit } from "../cvs/edit-routes.js"
import type { CvStore, CvVersionRow } from "../cvs/store.js"
import { MAX_FACTS } from "../facts/routes.js"
import type { FactStore } from "../facts/store.js"
import { plainText } from "../interviews/jobs.js"
import type { InterviewStore } from "../interviews/store.js"
import type { OpportunityStore } from "../opportunities/store.js"
import { shortId } from "./context.js"

/** How much of a job description Lynx reads. */
export const JOB_DESCRIPTION_CHARS = 4000

export type ToolDeps = {
  userId: string
  aiClient: AiClient
  candidates: CandidateStore
  facts: FactStore
  opportunities: OpportunityStore | undefined
  cvs: CvStore | undefined
  interviews: InterviewStore | undefined
}

export type ToolOutcome = { result: unknown; card?: LynxCard }

const refuse = (error: string): ToolOutcome => ({ result: { error } })

/** A country name or code as the model wrote it, as the code the feed stores. */
export function countryCode(value: string): string | null {
  const wanted = value.trim().toLowerCase()
  for (const [code, name] of Object.entries(COUNTRIES)) {
    if (code.toLowerCase() === wanted || name.toLowerCase() === wanted) return code
  }
  if (["uae", "dubai", "abu dhabi"].includes(wanted)) return "AE"
  if (["uk", "britain", "england"].includes(wanted)) return "GB"
  if (["usa", "us", "america"].includes(wanted)) return "US"
  return null
}

const place = (row: { city: string | null; country: string | null; location: string | null }) =>
  row.location ??
  ([
    row.city,
    row.country ? (COUNTRIES[row.country as keyof typeof COUNTRIES] ?? row.country) : null,
  ]
    .filter(Boolean)
    .join(", ") ||
    null)

/** The CV Lynx works on: the latest version of the CV used for matching, else the newest. */
async function currentCv(
  cvs: CvStore,
  candidates: CandidateStore
): Promise<{ cvId: string; current: CvVersionRow; matching: number | null } | null> {
  const parsed = (await cvs.listCvs()).filter((cv) => cv.status === "parsed")
  if (!parsed.length) return null
  const matchingId = (await candidates.get())?.matching_cv_version_id ?? null
  for (const cv of parsed) {
    const versions = matchingId ? await cvs.listVersions(cv.id) : []
    const matching = versions.find((v) => v.id === matchingId)
    if (matching) {
      const current = await cvs.getVersion(cv.id)
      if (current) return { cvId: cv.id, current, matching: matching.version }
    }
  }
  const current = await cvs.getVersion(parsed[0]!.id)
  return current ? { cvId: parsed[0]!.id, current, matching: null } : null
}

async function run(name: LynxToolName, raw: unknown, deps: ToolDeps): Promise<ToolOutcome> {
  switch (name) {
    case "find_jobs": {
      const args = LynxToolArgs.find_jobs.parse(raw)
      const opportunities = deps.opportunities
      if (!opportunities) return refuse("Opportunities aren't available right now.")
      const country = args.country ? countryCode(args.country) : null
      const search = (query?: string) =>
        opportunities.feed({
          view: args.kind,
          query,
          country: country ?? undefined,
          remote: args.remote_only,
          saved: false,
          affiliated: false,
          limit: args.limit,
          offset: 0,
        })
      let rows = await search(args.query || undefined)
      // The search reads titles and companies, so a role worded differently ("ICU nurse" for
      // "Intensive Care Nurse") finds nothing: offer the jobs ranked for them, and say so.
      let closest = false
      if (!rows.length && args.query) {
        rows = (await search()).filter((row) => row.match_rank !== null)
        closest = rows.length > 0
      }
      const items: LynxJobItem[] = rows.map((row) => ({
        id: row.id,
        title: row.title,
        company: row.company,
        place: place(row),
        reason: row.match_reason,
      }))
      const result = {
        total: closest ? rows.length : (rows[0]?.total ?? 0),
        role_not_found: closest
          ? `No open listing names "${args.query}". These are the closest to their profile instead.`
          : undefined,
        country_filter: args.country && !country ? "not recognised, so not applied" : undefined,
        items: rows.map((row, i) => ({
          id: row.id,
          title: row.title,
          company: row.company,
          place: items[i]!.place,
          remote: row.remote,
          affiliated: row.is_affiliated,
          posted: row.posted_at?.slice(0, 10) ?? null,
          deadline: row.deadline,
          fit: row.match_label,
          why: row.match_reason,
        })),
        shown_to_candidate: items.length > 0,
      }
      return items.length ? { result, card: { kind: "jobs", items } } : { result }
    }

    case "get_job": {
      const args = LynxToolArgs.get_job.parse(raw)
      if (!deps.opportunities) return refuse("Opportunities aren't available right now.")
      const job = await deps.opportunities.job(args.job_id)
      if (!job) return refuse("No open opportunity with that id.")
      const description = job.description ? plainText(job.description) : null
      return {
        result: {
          id: job.id,
          title: job.title,
          company: job.company,
          place: place(job),
          remote: job.remote,
          employment_type: job.employment_type,
          seniority: job.seniority,
          field: job.field,
          salary: job.salary_text,
          posted: job.posted_at?.slice(0, 10) ?? null,
          deadline: job.deadline,
          how_to_apply: job.is_affiliated
            ? "On Hyperlynx, from the job's page"
            : `On ${job.source_name}, from the job's page`,
          page: `/app/opportunities/${job.id}`,
          fit: job.match_label,
          why: job.match_reason,
          description: description?.slice(0, JOB_DESCRIPTION_CHARS) ?? null,
          description_cut: (description?.length ?? 0) > JOB_DESCRIPTION_CHARS,
        },
      }
    }

    case "read_cv": {
      LynxToolArgs.read_cv.parse(raw)
      if (!deps.cvs) return refuse("CVs aren't available right now.")
      const cv = await currentCv(deps.cvs, deps.candidates)
      if (!cv)
        return refuse("They have no CV that Lynx has read yet; they can upload one at /app/cv.")
      const data = cv.current.data
      return {
        result: {
          version: cv.current.version,
          used_for_matching: cv.matching,
          headline: data.basics.headline ?? null,
          sections: Object.fromEntries(
            (Object.keys(CV_SECTIONS) as (keyof typeof CV_SECTIONS)[])
              .filter((section) => section !== "basics")
              .map((section) => [section, sectionText(section, getSection(data, section))])
          ),
        },
      }
    }

    case "suggest_cv_edit": {
      const args = LynxToolArgs.suggest_cv_edit.parse(raw)
      if (!deps.cvs) return refuse("CVs aren't available right now.")
      const cv = await currentCv(deps.cvs, deps.candidates)
      if (!cv)
        return refuse("They have no CV that Lynx has read yet; they can upload one at /app/cv.")
      const target = (await deps.candidates.get())?.target_roles[0] ?? null
      try {
        const proposal = await proposeEdit(
          deps.aiClient,
          deps.userId,
          cv.current.data,
          args.section,
          args.instruction,
          target
        )
        const before = sectionText(args.section, proposal.before)
        const after = sectionText(args.section, proposal.after)
        if (before === after)
          return refuse("The draft came out the same as the CV; nothing to show.")
        return {
          result: {
            drafted: true,
            section: CV_SECTIONS[args.section],
            after,
            explanation: proposal.explanation,
            warnings: proposal.warnings,
            next_step: "Shown as a card: nothing changes until they press Apply.",
          },
          card: {
            kind: "cv_edit",
            cvId: cv.cvId,
            version: cv.current.version,
            section: args.section,
            instruction: args.instruction,
            before: proposal.before,
            after: proposal.after,
            explanation: proposal.explanation,
            warnings: proposal.warnings,
            status: "proposed",
          },
        }
      } catch (error) {
        if (error instanceof AiError && error.code === "capped") {
          return refuse("They have used today's CV edits; they can edit by hand at /app/cv.")
        }
        return refuse("The CV edit failed; they can try again or edit at /app/cv.")
      }
    }

    case "remember": {
      const args = LynxToolArgs.remember.parse(raw)
      if ((await deps.facts.count()) >= MAX_FACTS) {
        return refuse(
          "Lynx already holds the most facts it keeps; they can tidy them at /app/profile."
        )
      }
      const [fact] = await deps.facts.add([
        { category: args.category, text: args.text, source: "chat" },
      ])
      if (!fact) return refuse("The fact wasn't saved.")
      return {
        result: { saved: true, id: shortId(fact.id), shown_with_undo: true },
        card: {
          kind: "fact",
          factId: fact.id,
          category: fact.category,
          text: fact.text,
          status: "saved",
        },
      }
    }

    case "correct_fact": {
      const args = LynxToolArgs.correct_fact.parse(raw)
      const matches = (await deps.facts.list()).filter((f) => shortId(f.id) === args.fact_id)
      const fact = matches.length === 1 ? matches[0] : undefined
      if (!fact)
        return refuse("No single fact with that id; ask them to change it at /app/profile.")
      const before = { text: fact.text, source: fact.source }
      const updated = await deps.facts.update(
        fact.id,
        { category: fact.category, text: args.text },
        "chat"
      )
      if (!updated) return refuse("The fact wasn't changed.")
      return {
        result: { changed: true, id: args.fact_id, shown_with_undo: true },
        card: {
          kind: "fact_changed",
          factId: fact.id,
          category: fact.category,
          before: before.text,
          beforeSource: before.source,
          after: updated.text,
          status: "saved",
        },
      }
    }

    case "practice_interview": {
      const args = LynxToolArgs.practice_interview.parse(raw)
      const since = Date.now() - 24 * 60 * 60 * 1000
      const taken = deps.interviews
        ? (await deps.interviews.listForCandidate(deps.userId)).filter(
            (row) =>
              row.kind === "practice" &&
              row.status !== "failed" &&
              row.status !== "no_show" &&
              Date.parse(row.created_at) > since
          ).length
        : 0
      const left = Math.max(0, PRACTICE_PER_DAY - taken)
      if (left === 0) {
        return refuse("They have used today's three practice interviews; more tomorrow.")
      }
      return {
        result: { offered: true, left_today: left, shown_as_button: true },
        card: {
          kind: "interview",
          track: args.track,
          href: `/app/interviews/new?kind=practice&track=${args.track}`,
          left,
        },
      }
    }
  }
}

/** Runs one tool the model called; bad arguments and failures come back as an error. */
export async function runTool(call: AiToolCall, deps: ToolDeps): Promise<ToolOutcome> {
  if (!isLynxTool(call.name)) return refuse(`There is no tool called ${call.name}.`)
  const args = LynxToolArgs[call.name].safeParse(call.args)
  if (!args.success) {
    return refuse(`Those arguments don't fit ${call.name}: ${args.error.issues[0]?.message ?? ""}`)
  }
  try {
    return await run(call.name, args.data, deps)
  } catch {
    return refuse(`${call.name} failed; say so and suggest the page where they can do it.`)
  }
}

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
      }
    })
    .join("\n")
}

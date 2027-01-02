// GENERATED from packages/shared/src/results.ts by scripts/shared-sync.mjs.
// Do not edit: change the original and run `pnpm shared:sync`.

import { z } from "zod"

import { CvData } from "./cv.js"

/**
 * What a Core customer gets (chunk 9.4, ADR 0017): three CVs, a LinkedIn
 * document and a 90-day roadmap. Lynx drafts them at night. Mirror of
 * services/ai/lynx_ai/results/documents.py: change both together;
 * fixtures/results-sample.json is checked against both.
 */

export const ResultKind = z.enum(["cv", "linkedin", "roadmap"])
export type ResultKind = z.infer<typeof ResultKind>

/** 90 days are 12 weeks and 6 days. */
export const ROADMAP_WEEKS = 13

const text = z.string()
const week = z.number().int().min(1).max(ROADMAP_WEEKS)

export const CvDraft = z.object({
  cv: CvData,
  /** What the posting asks for and the customer hasn't shown. For the team. */
  missing: z.array(text),
})
export type CvDraft = z.infer<typeof CvDraft>

/** A text on their profile: as it is, and as it should be. */
const Change = z.object({ now: text.nullable(), suggested: text, why: text })

export const LinkedinDoc = z.object({
  target: text,
  headline: Change,
  about: Change,
  jobs: z.array(Change.extend({ title: text, company: text })),
  skills: z.object({
    /** To show on top of the profile. */
    first: z.array(text),
    add: z.array(text),
    remove: z.array(text),
  }),
  fixes: z.array(z.object({ where: text, change: text, why: text })),
  featured: z.array(text),
  posts: z.array(z.object({ idea: text, opening: text })),
})
export type LinkedinDoc = z.infer<typeof LinkedinDoc>

export const RoadmapDoc = z.object({
  target: text,
  /** "3 to 5": the hours a week it is made for. */
  hours: text.nullable(),
  standing: text,
  roles: z.array(z.object({ title: text, fit: z.enum(["now", "stretch"]), why: text })),
  gaps: z.array(z.object({ gap: text, action: text, week })),
  weeks: z.array(z.object({ week, focus: text, tasks: z.array(text) })),
  checkpoints: z.array(z.object({ week, good: text, otherwise: text })),
})
export type RoadmapDoc = z.infer<typeof RoadmapDoc>

/** One sentence of a draft, and what stands behind it. */
export const ResultCheck = z.object({
  where: text,
  text,
  /**
   * backed: the customer told us so, in the lines under `evidence`;
   * advice: it claims nothing; open: somebody has to look at it.
   */
  verdict: z.enum(["backed", "advice", "open"]),
  evidence: z.array(text),
  note: text.nullable(),
})
export type ResultCheck = z.infer<typeof ResultCheck>

/** Where one of the five stands; public.draft_states() decides. */
export const ResultState = z.enum(["waiting", "due", "failed", "ready"])
export type ResultState = z.infer<typeof ResultState>

/** What the team calls each of the five. */
export function resultTitle(kind: ResultKind, role: string): string {
  if (kind === "linkedin") return "LinkedIn document"
  if (kind === "roadmap") return "90-day roadmap"
  return role ? `CV for ${role}` : "CV"
}

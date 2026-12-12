import type { FastifyRequest } from "fastify"

import { CvData } from "../../shared/cv.js"
import { setSection } from "../../shared/cv-edit.js"
import type { FactSource } from "../../shared/facts.js"
import { isLynxTool, LYNX_TOOL_STATUS } from "../../shared/lynx.js"
import type { CandidateStore } from "../candidates/store.js"
import type { CvStore } from "../cvs/store.js"
import type { FactStore } from "../facts/store.js"
import type { InterviewStore } from "../interviews/store.js"
import type { OpportunityStore } from "../opportunities/store.js"
import type { CardOutcome, LynxArea } from "./area.js"
import { candidateContext } from "./context.js"
import { runTool } from "./tools.js"

/** A fact's source to restore on Undo; a CV's link is gone after an edit. */
const restoredSource = (source: string): FactSource =>
  source === "chat" || source === "interview" ? source : "candidate"

/** Lynx for candidates (7.1-7.2): their profile, facts, CV, jobs and interviews. */
export function candidateArea(deps: {
  candidateStoreFor: (request: FastifyRequest) => CandidateStore | undefined
  factStoreFor: (request: FastifyRequest) => FactStore | undefined
  opportunityStoreFor: (request: FastifyRequest) => OpportunityStore | undefined
  cvStoreFor: (request: FastifyRequest) => CvStore | undefined
  interviewStore: InterviewStore | undefined
}): LynxArea {
  return {
    name: "candidate",
    path: "/v1/lynx/chat",
    cardActions:
      "`undo` for a fact Lynx saved or changed; `apply` (saves the edit as a new CV " +
      "version, if the CV hasn't changed since; else 409 cv_changed) or `dismiss` for a " +
      "CV edit it drafted.",
    session(request) {
      const candidates = deps.candidateStoreFor(request)
      const facts = deps.factStoreFor(request)
      const cvs = deps.cvStoreFor(request)
      if (!candidates || !facts) return null
      const userId = request.user!.id
      return {
        async context({ firstName, page }) {
          const [candidate, rows] = await Promise.all([candidates.get(), facts.list()])
          return candidateContext({ firstName, candidate, facts: rows, page })
        },
        status: (tool) => (isLynxTool(tool) ? { tool, label: LYNX_TOOL_STATUS[tool] } : null),
        run: (call, aiClient) =>
          runTool(call, {
            userId,
            aiClient,
            candidates,
            facts,
            opportunities: deps.opportunityStoreFor(request),
            cvs,
            interviews: deps.interviewStore,
          }),
        show: async (cards) => cards,
        async act(card, action): Promise<CardOutcome> {
          if ((card.kind === "fact" || card.kind === "fact_changed") && action === "undo") {
            if (card.status !== "saved") return { status: 409, error: "already_done" }
            // Undo puts back what Lynx changed, never over the person's own later edit.
            const current = (await facts.list()).find((f) => f.id === card.factId)
            const saved = card.kind === "fact" ? card.text : card.after
            if (current && current.text !== saved) return { status: 409, error: "fact_edited" }
            if (card.kind === "fact") {
              // Deleted on the profile already: nothing left to undo.
              if (current) await facts.remove(card.factId)
            } else {
              if (!current) return { status: 409, error: "fact_gone" }
              await facts.update(
                card.factId,
                { category: current.category, text: card.before },
                restoredSource(card.beforeSource)
              )
            }
            return { card: { ...card, status: "undone" } }
          }
          if (card.kind === "cv_edit" && (action === "apply" || action === "dismiss")) {
            if (card.status !== "proposed") return { status: 409, error: "already_done" }
            if (action === "dismiss") return { card: { ...card, status: "dismissed" } }
            if (!cvs) return { status: 503, error: "database_not_configured" }
            const cv = await cvs.getCv(card.cvId)
            const latest = cv?.status === "parsed" ? await cvs.getVersion(cv.id) : null
            if (!latest) return { status: 404, error: "cv_not_found" }
            if (latest.version !== card.version) return { status: 409, error: "cv_changed" }
            const data = CvData.parse(setSection(latest.data, card.section, card.after))
            const saved = await cvs.addVersion(latest.cv_id, {
              source: "ai_edit",
              label: `Lynx: ${card.instruction}`.slice(0, 120),
              data,
            })
            return { card: { ...card, status: "applied", savedVersion: saved.version } }
          }
          return { status: 422, error: "not_allowed" }
        },
      }
    },
  }
}

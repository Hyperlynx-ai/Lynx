import type { FastifyRequest } from "fastify"

import { COUNTRIES } from "../../shared/candidate.js"
import {
  isLynxRecruiterTool,
  LYNX_RECRUITER_TOOL_STATUS,
  type LynxCard,
} from "../../shared/lynx.js"
import { PostingInput, publishProblems } from "../../shared/postings.js"
import type { ApplicationStore } from "../applications/store.js"
import type { InterviewStore } from "../interviews/store.js"
import { toFields, today, toPosting } from "../postings/routes.js"
import type { PostingStore } from "../postings/store.js"
import type { CompanyRow, RecruiterStore } from "../recruiters/store.js"
import { searchView } from "../search/run.js"
import type { SearchStore } from "../search/store.js"
import type { CardOutcome, LynxArea } from "./area.js"
import { CARD_CANDIDATES, runRecruiterTool, toCandidateItem } from "./recruiter-tools.js"

/** What services/ai's lynx_recruiter expects as `context` (snake_case, Python). */
export function recruiterContext(input: {
  firstName: string | null
  page: string | undefined
  company: CompanyRow | null
  now?: Date
}) {
  const { company } = input
  return {
    first_name: input.firstName,
    page: input.page ?? null,
    today: (input.now ?? new Date()).toISOString().slice(0, 10),
    company: company
      ? {
          name: company.name,
          status: company.status,
          country: company.country
            ? (COUNTRIES[company.country as keyof typeof COUNTRIES] ?? company.country)
            : null,
          about: company.about?.slice(0, 1000) ?? null,
        }
      : null,
  }
}

/**
 * Lynx for recruiters (7.4): their company's jobs and applicants, candidate
 * search and job descriptions. It keeps no memory about recruiters (owner).
 */
export function recruiterArea(deps: {
  recruiterStore: RecruiterStore | undefined
  postingStore: PostingStore | undefined
  applicationStore: ApplicationStore | undefined
  searchStore: SearchStore | undefined
  interviewStore: InterviewStore | undefined
}): LynxArea {
  return {
    name: "recruiter",
    path: "/v1/lynx/recruiter/chat",
    cardActions:
      "`apply` or `dismiss`. For a new job Lynx drafted, apply saves it as a draft; for a " +
      "job's new description, apply saves it if the job hasn't changed since (else 409 " +
      "job_changed). Nothing is ever published from here.",
    session(request: FastifyRequest) {
      const { recruiterStore, postingStore, applicationStore, searchStore } = deps
      if (!recruiterStore || !postingStore || !applicationStore || !searchStore) return null
      const userId = request.user!.id
      let found: Promise<CompanyRow | null> | undefined
      const company = () =>
        (found ??= recruiterStore
          .membership(userId)
          .then((m) => (m ? recruiterStore.company(m.company_id) : null)))

      /** The search's people as they are now: who opted out since is gone (ADR 0014). */
      async function people(card: LynxCard & { kind: "candidates" }): Promise<LynxCard> {
        const mine = await company()
        const row =
          mine?.status === "approved" ? await searchStore!.get(card.searchId, userId) : null
        if (!row || row.company_id !== mine?.id) return { ...card, items: null }
        const view = await searchView(row, searchStore!, postingStore!)
        return {
          ...card,
          total: view.candidates.length,
          items: view.candidates.slice(0, CARD_CANDIDATES).map(toCandidateItem),
        }
      }

      return {
        async context({ firstName, page }) {
          return recruiterContext({ firstName, page, company: await company() })
        },
        status: (tool) =>
          isLynxRecruiterTool(tool) ? { tool, label: LYNX_RECRUITER_TOOL_STATUS[tool] } : null,
        run: async (call, aiClient) =>
          runRecruiterTool(call, {
            userId,
            company: await company(),
            aiClient,
            postings: postingStore,
            applications: applicationStore,
            searches: searchStore,
            interviews: deps.interviewStore,
            log: request.log,
          }),
        show: (cards) =>
          Promise.all(cards.map((card) => (card.kind === "candidates" ? people(card) : card))),
        async act(card, action): Promise<CardOutcome> {
          if (action === "undo" || (card.kind !== "job_draft" && card.kind !== "job_edit")) {
            return { status: 422, error: "not_allowed" }
          }
          if (card.status !== "proposed") return { status: 409, error: "already_done" }
          if (action === "dismiss") return { card: { ...card, status: "dismissed" } }
          const mine = await company()
          if (!mine) return { status: 404, error: "no_company" }
          if (card.kind === "job_draft") {
            const input = PostingInput.safeParse({
              ...card.job,
              salaryMin: null,
              salaryMax: null,
              salaryCurrency: null,
              salaryPeriod: null,
              deadline: null,
              screeningQuestions: [],
              requireInterview: false,
            })
            if (!input.success) return { status: 422, error: "not_allowed" }
            const saved = await postingStore.create(mine.id, userId, toFields(input.data))
            return { card: { ...card, status: "applied", postingId: saved.id } }
          }
          const job = await postingStore.get(mine.id, card.postingId)
          if (!job) return { status: 404, error: "job_not_found" }
          if (job.updated_at !== card.updatedAt) return { status: 409, error: "job_changed" }
          const input = PostingInput.safeParse({ ...toPosting(job), description: card.after })
          if (!input.success) return { status: 422, error: "not_allowed" }
          if (job.status === "published" && publishProblems(input.data, today()).length) {
            return { status: 422, error: "cannot_publish" }
          }
          await postingStore.update(mine.id, job.id, toFields(input.data))
          return { card: { ...card, status: "applied", live: job.status === "published" } }
        },
      }
    },
  }
}

import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import { COUNTRIES } from "../../shared/candidate.js"
import { FIELDS_OF_WORK } from "../../shared/jobs.js"
import {
  JobDraftInput,
  PostingInput,
  PostingStatus,
  publishProblems,
  salaryText,
} from "../../shared/postings.js"
import { AiError, AiUsage, type AiClient } from "../ai/client.js"
import type { RecruiterStore } from "../recruiters/store.js"
import type { PostingFields, PostingRow, PostingStore } from "./store.js"

const ErrorResponse = z.object({ error: z.string() })
const Problems = z.object({ error: z.string(), problems: z.array(z.string()) })

export const Posting = z.object({
  id: z.string(),
  status: PostingStatus,
  title: z.string(),
  employmentType: z.string(),
  field: z.string(),
  seniority: z.string(),
  country: z.string().nullable(),
  city: z.string().nullable(),
  remote: z.boolean(),
  salaryMin: z.number().nullable(),
  salaryMax: z.number().nullable(),
  salaryCurrency: z.string().nullable(),
  salaryPeriod: z.string().nullable(),
  salaryText: z.string().nullable(),
  description: z.string(),
  deadline: z.string().nullable(),
  screeningQuestions: z.array(z.string()),
  requireInterview: z.boolean(),
  /** The job's id in the candidate feed, once published. */
  jobId: z.string().nullable(),
  publishedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  updatedAt: z.string(),
})

export const toPosting = (row: PostingRow): z.infer<typeof Posting> => ({
  id: row.id,
  status: row.status,
  title: row.title,
  employmentType: row.employment_type,
  field: row.field,
  seniority: row.seniority,
  country: row.country,
  city: row.city,
  remote: row.remote,
  salaryMin: row.salary_min,
  salaryMax: row.salary_max,
  salaryCurrency: row.salary_currency,
  salaryPeriod: row.salary_period,
  salaryText: salaryText(row.salary_min, row.salary_max, row.salary_currency, row.salary_period),
  description: row.description,
  deadline: row.deadline,
  screeningQuestions: row.screening_questions,
  requireInterview: row.require_interview,
  jobId: row.job_id,
  publishedAt: row.published_at,
  closedAt: row.closed_at,
  updatedAt: row.updated_at,
})

const toFields = (input: PostingInput): PostingFields => ({
  title: input.title,
  employment_type: input.employmentType,
  field: input.field,
  seniority: input.seniority,
  country: input.country,
  city: input.city || null,
  remote: input.remote,
  salary_min: input.salaryMin,
  salary_max: input.salaryMax,
  salary_currency:
    input.salaryMin === null && input.salaryMax === null ? null : input.salaryCurrency,
  salary_period: input.salaryMin === null && input.salaryMax === null ? null : input.salaryPeriod,
  description: input.description,
  deadline: input.deadline,
  screening_questions: input.screeningQuestions,
  require_interview: input.requireInterview,
})

/** Today in UTC as YYYY-MM-DD (deadlines are dates). */
const today = () => new Date().toISOString().slice(0, 10)

const DraftResponse = z.object({
  description: z.string(),
  left_out: z.array(z.string()),
  usage: AiUsage,
})

type PostingRoutesOptions = {
  requireUser: preHandlerHookHandler
  requireRecruiter: preHandlerHookHandler
  recruiterStore: RecruiterStore | undefined
  postingStore: PostingStore | undefined
  aiClient: AiClient | undefined
}

/** Recruiters' job postings and "Draft with Lynx" (chunk 4.2). */
export const postingRoutes: FastifyPluginAsyncZod<PostingRoutesOptions> = async (
  app,
  { requireUser, requireRecruiter, recruiterStore, postingStore, aiClient }
) => {
  const preHandler = [requireUser, requireRecruiter]
  const doc = { tags: ["recruiter"], security: [{ bearer: [] }] }

  /** The caller's company (any member may manage its jobs), or a reply. */
  async function companyOr(request: FastifyRequest, reply: FastifyReply) {
    if (!recruiterStore || !postingStore) {
      void reply.code(503).send({ error: "database_not_configured" })
      return null
    }
    const membership = await recruiterStore.membership(request.user!.id)
    const company = membership ? await recruiterStore.company(membership.company_id) : null
    if (!company) {
      void reply.code(404).send({ error: "no_company" })
      return null
    }
    return { company, postings: postingStore }
  }

  app.get(
    "/recruiter/jobs",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "The company's jobs, newest change first",
        response: {
          200: z.object({
            jobs: z.array(Posting.extend({ applicants: z.number() })),
            /** Only approved companies publish; pending ones draft. */
            canPublish: z.boolean(),
          }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await companyOr(request, reply)
      if (!ctx) return reply
      const rows = await ctx.postings.list(ctx.company.id)
      return {
        jobs: rows.map((r) => ({ ...toPosting(r), applicants: r.applicant_count ?? 0 })),
        canPublish: ctx.company.status === "approved",
      }
    }
  )

  app.post(
    "/recruiter/jobs",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Save a new job as a draft",
        body: PostingInput,
        response: {
          201: z.object({ job: Posting }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await companyOr(request, reply)
      if (!ctx) return reply
      const row = await ctx.postings.create(
        ctx.company.id,
        request.user!.id,
        toFields(request.body)
      )
      return reply.code(201).send({ job: toPosting(row) })
    }
  )

  app.get(
    "/recruiter/jobs/:id",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "One of the company's jobs",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({ job: Posting, canPublish: z.boolean() }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await companyOr(request, reply)
      if (!ctx) return reply
      const row = await ctx.postings.get(ctx.company.id, request.params.id)
      if (!row) return reply.code(404).send({ error: "not_found" })
      return { job: toPosting(row), canPublish: ctx.company.status === "approved" }
    }
  )

  app.put(
    "/recruiter/jobs/:id",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Save changes to a job (a published job changes in the feed at once)",
        params: z.object({ id: z.uuid() }),
        body: PostingInput,
        response: {
          200: z.object({ job: Posting }),
          403: ErrorResponse,
          404: ErrorResponse,
          422: Problems,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await companyOr(request, reply)
      if (!ctx) return reply
      const current = await ctx.postings.get(ctx.company.id, request.params.id)
      if (!current) return reply.code(404).send({ error: "not_found" })
      if (current.status === "published") {
        const problems = publishProblems(request.body, today())
        if (problems.length) return reply.code(422).send({ error: "cannot_publish", problems })
      }
      const row = await ctx.postings.update(ctx.company.id, current.id, toFields(request.body))
      if (!row) return reply.code(404).send({ error: "not_found" })
      return { job: toPosting(row) }
    }
  )

  app.post(
    "/recruiter/jobs/:id/status",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Publish, close or reopen a job (publishing needs an approved company)",
        params: z.object({ id: z.uuid() }),
        body: z.object({ status: z.enum(["published", "closed"]) }),
        response: {
          200: z.object({ job: Posting }),
          403: ErrorResponse,
          404: ErrorResponse,
          422: Problems,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await companyOr(request, reply)
      if (!ctx) return reply
      const current = await ctx.postings.get(ctx.company.id, request.params.id)
      if (!current) return reply.code(404).send({ error: "not_found" })
      const { status } = request.body
      if (status === "published") {
        if (ctx.company.status !== "approved") {
          return reply.code(403).send({ error: "company_not_approved" })
        }
        const problems = publishProblems(current, today())
        if (problems.length) return reply.code(422).send({ error: "cannot_publish", problems })
      }
      const row = await ctx.postings.setStatus(ctx.company.id, current.id, status)
      if (!row) return reply.code(404).send({ error: "not_found" })
      return { job: toPosting(row) }
    }
  )

  app.delete(
    "/recruiter/jobs/:id",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Delete a draft (published jobs are closed instead)",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({ ok: z.literal(true) }),
          403: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await companyOr(request, reply)
      if (!ctx) return reply
      const current = await ctx.postings.get(ctx.company.id, request.params.id)
      if (!current) return reply.code(404).send({ error: "not_found" })
      if (!(await ctx.postings.removeDraft(ctx.company.id, current.id))) {
        return reply.code(409).send({ error: "not_a_draft" })
      }
      return { ok: true as const }
    }
  )

  app.post(
    "/recruiter/jobs/draft-description",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Draft a job description with Lynx from the job's details and notes",
        body: JobDraftInput,
        response: {
          200: z.object({ description: z.string(), leftOut: z.array(z.string()) }),
          403: ErrorResponse,
          404: ErrorResponse,
          429: ErrorResponse,
          502: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await companyOr(request, reply)
      if (!ctx) return reply
      if (!aiClient) return reply.code(503).send({ error: "ai_not_configured" })
      const b = request.body
      const country = b.country
        ? (COUNTRIES[b.country as keyof typeof COUNTRIES] ?? b.country)
        : null
      try {
        const result = await aiClient.call(
          "job_draft",
          "/v1/jobs/draft",
          {
            title: b.title,
            company: ctx.company.name,
            company_about: ctx.company.about,
            employment_type: b.employmentType,
            seniority: b.seniority,
            field: FIELDS_OF_WORK[b.field as keyof typeof FIELDS_OF_WORK] ?? b.field,
            location: [b.city, country].filter(Boolean).join(", ") || null,
            remote: b.remote,
            salary: b.salary,
            notes: b.notes,
          },
          request.user!.id,
          DraftResponse
        )
        return { description: result.description, leftOut: result.left_out }
      } catch (error) {
        if (!(error instanceof AiError)) throw error
        if (error.code === "capped") return reply.code(429).send({ error: "daily_limit" })
        if (error.code === "not_configured")
          return reply.code(503).send({ error: "ai_not_configured" })
        return reply.code(502).send({ error: "ai_failed" })
      }
    }
  )
}

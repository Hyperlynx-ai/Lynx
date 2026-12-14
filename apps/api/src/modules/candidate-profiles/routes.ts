import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import { ApplicationStage } from "../../shared/applications.js"
import {
  CandidateResult,
  INVITES_PER_DAY,
  PROFILE_VIEWS_PER_DAY,
  SHORTLIST_CANDIDATES_MAX,
  ShortlistInput,
  SHORTLISTS_MAX,
} from "../../shared/search.js"
import { SharedInterview, toSharedInterview } from "../applications/routes.js"
import { PLAYBACK_SECONDS, type RecordingFiles } from "../interviews/recordings.js"
import type { InterviewStore } from "../interviews/store.js"
import type { PostingRow, PostingStore } from "../postings/store.js"
import type { RecruiterStore } from "../recruiters/store.js"
import {
  ProfileError,
  type CandidateProfileStore,
  type QuotaRow,
  type ShortlistEntryRow,
} from "./store.js"

const ErrorResponse = z.object({ error: z.string() })
/** Skill chips on a shortlist card, as in search results. */
const CARD_SKILLS = 8

const Quota = z.object({
  used: z.number(),
  limit: z.number(),
  /** When the oldest of the day's views frees up (null when none is used). */
  nextFreeAt: z.string().nullable(),
})

const toQuota = (row: QuotaRow): z.infer<typeof Quota> => ({
  used: row.used,
  limit: PROFILE_VIEWS_PER_DAY,
  nextFreeAt: row.next_free_at,
})

/** Everything a recruiter sees on a candidate's full profile (6.3, ADR 0014). */
const CandidateProfile = z.object({
  candidateId: z.string(),
  /** The full name: shown once the profile is opened (owner, 2026-12-09). */
  name: z.string().nullable(),
  headline: z.string().nullable(),
  location: z.string().nullable(),
  targetRoles: z.array(z.string()),
  experienceLevel: z.string().nullable(),
  yearsExperience: z.number().nullable(),
  educationLevel: z.string().nullable(),
  countries: z.array(z.string()),
  visaStatus: z.string().nullable(),
  pathways: z.array(z.string()),
  skills: z.array(z.string()),
  languages: z.array(z.string()),
  /** Null when the candidate keeps them hidden (and hasn't applied to the company). */
  contact: z
    .object({
      email: z.string().nullable(),
      phone: z.string().nullable(),
      phoneIsWhatsapp: z.boolean(),
    })
    .nullable(),
  /** The CV Lynx read for search (structured CvData). */
  cv: z
    .object({
      label: z.string().nullable(),
      version: z.number(),
      fileName: z.string().nullable(),
      data: z.unknown(),
    })
    .nullable(),
  /** Lynx's verification interview, when the candidate shares its results (5.4). */
  interview: SharedInterview.nullable(),
  /** Their applications to the company's jobs. */
  applications: z.array(
    z.object({
      id: z.string(),
      postingId: z.string(),
      jobTitle: z.string(),
      stage: ApplicationStage,
      withdrawn: z.boolean(),
      createdAt: z.string(),
    })
  ),
  invites: z.array(
    z.object({ postingId: z.string(), jobTitle: z.string(), createdAt: z.string() })
  ),
  /** The company's shortlists, and whether each holds the candidate. */
  shortlists: z.array(z.object({ id: z.string(), name: z.string(), included: z.boolean() })),
  /** The company's open jobs, for "Invite to apply". */
  jobs: z.array(z.object({ id: z.string(), title: z.string() })),
  /** This opening: whether it took a view, and whether the candidate applied to the company. */
  view: z.object({ counted: z.boolean(), applicant: z.boolean() }),
  quota: Quota,
})

const ShortlistSummary = z.object({
  id: z.string(),
  name: z.string(),
  /** Candidates who can still be found. */
  candidates: z.number(),
  updatedAt: z.string(),
})

const ShortlistCandidate = CandidateResult.omit({ rank: true, fit: true, reason: true }).extend({
  addedAt: z.string(),
})

const toEntry = (row: ShortlistEntryRow): z.infer<typeof ShortlistCandidate> => ({
  candidateId: row.candidate_id,
  shortName: row.short_name,
  headline: row.headline,
  targetRoles: row.target_roles ?? [],
  experienceLevel: row.experience_level,
  yearsExperience: row.years_experience === null ? null : Number(row.years_experience),
  location: row.current_location,
  countries: row.countries ?? [],
  skills: (row.skills ?? []).slice(0, CARD_SKILLS),
  verified: row.verified,
  score: row.score,
  addedAt: row.added_at,
})

/** A published job that still takes applications. */
const isOpen = (p: PostingRow, today = new Date().toISOString().slice(0, 10)) =>
  p.status === "published" && p.job_id !== null && (!p.deadline || p.deadline >= today)

const INVITE_ERRORS = {
  not_found: 404,
  job_not_open: 409,
  already_applied: 409,
  already_invited: 409,
  invite_limit: 429,
} as const

type CandidateProfileRoutesOptions = {
  requireUser: preHandlerHookHandler
  requireRecruiter: preHandlerHookHandler
  recruiterStore: RecruiterStore | undefined
  postingStore: PostingStore | undefined
  profileStore: CandidateProfileStore | undefined
  interviewStore?: InterviewStore | undefined
  recordingFiles?: RecordingFiles | undefined
}

/**
 * Full candidate profiles with the daily view limit, invitations to apply and
 * shortlists (chunk 6.3, ADR 0014). Members of approved companies only.
 */
export const candidateProfileRoutes: FastifyPluginAsyncZod<CandidateProfileRoutesOptions> = async (
  app,
  {
    requireUser,
    requireRecruiter,
    recruiterStore,
    postingStore,
    profileStore,
    interviewStore,
    recordingFiles,
  }
) => {
  const preHandler = [requireUser, requireRecruiter]
  const doc = { tags: ["recruiter"], security: [{ bearer: [] }] }
  const denied = { 403: ErrorResponse, 404: ErrorResponse, 503: ErrorResponse }

  async function approvedOr(request: FastifyRequest, reply: FastifyReply) {
    if (!recruiterStore || !postingStore || !profileStore) {
      void reply.code(503).send({ error: "database_not_configured" })
      return null
    }
    const membership = await recruiterStore.membership(request.user!.id)
    const company = membership ? await recruiterStore.company(membership.company_id) : null
    if (!company) {
      void reply.code(404).send({ error: "no_company" })
      return null
    }
    if (company.status !== "approved") {
      void reply.code(403).send({ error: "company_not_approved" })
      return null
    }
    return { company, postings: postingStore, profiles: profileStore }
  }

  /** The candidate's latest shared verification interview, with its recording when shared. */
  async function sharedInterview(candidateId: string) {
    const rows = (await interviewStore?.sharedVerifications(candidateId)) ?? []
    const latest = rows.find((r) => toSharedInterview(r) !== null)
    if (!latest) return null
    const recordingUrl =
      latest.share_recording && latest.recording_status === "ready" && latest.recording_path
        ? ((await recordingFiles?.playbackUrl(latest.recording_path, PLAYBACK_SECONDS)) ?? null)
        : null
    return { ...toSharedInterview(latest)!, recordingUrl }
  }

  // Profiles ------------------------------------------------------------------

  app.get(
    "/recruiter/candidates/views",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "How many full profiles the recruiter opened in the last 24 hours (limit 50)",
        response: { 200: z.object({ quota: Quota }), ...denied },
      },
    },
    async (request, reply) => {
      const ctx = await approvedOr(request, reply)
      if (!ctx) return reply
      return { quota: toQuota(await ctx.profiles.quota(request.user!.id)) }
    }
  )

  app.get(
    "/recruiter/candidates/:id",
    {
      preHandler,
      schema: {
        ...doc,
        summary:
          "A findable candidate's full profile. Logged; takes one of 50 views a day unless opened in the last 24 hours or the candidate applied to the company",
        params: z.object({ id: z.uuid() }),
        querystring: z.object({ search: z.uuid().optional() }),
        response: {
          200: z.object({ profile: CandidateProfile }),
          ...denied,
          429: z.object({ error: z.string(), quota: Quota }),
        },
      },
    },
    async (request, reply) => {
      const ctx = await approvedOr(request, reply)
      if (!ctx) return reply
      const userId = request.user!.id
      const candidateId = request.params.id
      const opened = await ctx.profiles.open(
        userId,
        candidateId,
        request.query.search ?? null,
        PROFILE_VIEWS_PER_DAY
      )
      if (!opened) return reply.code(404).send({ error: "not_found" })
      const quota = toQuota({ used: opened.used, next_free_at: opened.next_free_at })
      if (!opened.allowed) return reply.code(429).send({ error: "view_limit", quota })

      const [row, interview, applications, invites, shortlists, included, postings] =
        await Promise.all([
          ctx.profiles.profile(candidateId, opened.applicant),
          sharedInterview(candidateId),
          ctx.profiles.applications(ctx.company.id, candidateId),
          ctx.profiles.invites(ctx.company.id, candidateId),
          ctx.profiles.shortlists(userId),
          ctx.profiles.shortlistsWith(ctx.company.id, candidateId),
          ctx.postings.list(ctx.company.id),
        ])
      if (!row) return reply.code(404).send({ error: "not_found" })
      const withContact = opened.applicant || row.show_contact
      return {
        profile: {
          candidateId,
          name: row.full_name,
          headline: row.headline,
          location: row.current_location,
          targetRoles: row.target_roles,
          experienceLevel: row.experience_level,
          yearsExperience: row.years_experience,
          educationLevel: row.education_level,
          countries: row.countries,
          visaStatus: row.visa_status,
          pathways: row.pathways,
          skills: row.skills,
          languages: row.languages,
          contact: withContact
            ? { email: row.email, phone: row.phone, phoneIsWhatsapp: row.phone_is_whatsapp }
            : null,
          cv: row.cv
            ? {
                label: row.cv.label,
                version: row.cv.version,
                fileName: row.cv.file_name,
                data: row.cv.data,
              }
            : null,
          interview,
          applications: applications.map((a) => ({
            id: a.id,
            postingId: a.posting_id,
            jobTitle: a.posting_title,
            stage: ApplicationStage.catch("new").parse(a.stage),
            withdrawn: a.withdrawn_at !== null,
            createdAt: a.created_at,
          })),
          invites: invites.map((i) => ({
            postingId: i.posting_id,
            jobTitle: i.posting_title,
            createdAt: i.created_at,
          })),
          shortlists: shortlists.map((s) => ({
            id: s.id,
            name: s.name,
            included: included.includes(s.id),
          })),
          jobs: postings.filter((p) => isOpen(p)).map((p) => ({ id: p.id, title: p.title })),
          view: { counted: opened.counted, applicant: opened.applicant },
          quota,
        },
      }
    }
  )

  app.post(
    "/recruiter/candidates/:id/invites",
    {
      preHandler,
      config: { sendsEmail: true },
      schema: {
        ...doc,
        summary:
          "Invite a findable candidate to apply for one of the company's open jobs (they get a notification)",
        params: z.object({ id: z.uuid() }),
        body: z.object({ postingId: z.uuid() }),
        response: {
          201: z.object({ id: z.string() }),
          ...denied,
          409: ErrorResponse,
          429: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await approvedOr(request, reply)
      if (!ctx) return reply
      try {
        const id = await ctx.profiles.invite(
          request.user!.id,
          request.params.id,
          request.body.postingId,
          INVITES_PER_DAY
        )
        return reply.code(201).send({ id })
      } catch (error) {
        if (!(error instanceof ProfileError) || !(error.reason in INVITE_ERRORS)) throw error
        const reason = error.reason as keyof typeof INVITE_ERRORS
        return reply.code(INVITE_ERRORS[reason]).send({ error: reason })
      }
    }
  )

  // Shortlists ----------------------------------------------------------------

  app.get(
    "/recruiter/shortlists",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "The company's shortlists, most recently changed first",
        response: { 200: z.object({ shortlists: z.array(ShortlistSummary) }), ...denied },
      },
    },
    async (request, reply) => {
      const ctx = await approvedOr(request, reply)
      if (!ctx) return reply
      const rows = await ctx.profiles.shortlists(request.user!.id)
      return {
        shortlists: rows.map((s) => ({
          id: s.id,
          name: s.name,
          candidates: s.candidates,
          updatedAt: s.updated_at,
        })),
      }
    }
  )

  app.post(
    "/recruiter/shortlists",
    {
      preHandler,
      schema: {
        ...doc,
        summary:
          "Create a shortlist for the company, optionally with a first candidate (100 lists a company)",
        body: ShortlistInput.extend({ candidateId: z.uuid().optional() }),
        response: {
          201: z.object({ shortlist: ShortlistSummary }),
          ...denied,
          409: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await approvedOr(request, reply)
      if (!ctx) return reply
      const userId = request.user!.id
      try {
        const row = await ctx.profiles.createShortlist(userId, request.body.name, SHORTLISTS_MAX)
        const added = request.body.candidateId
          ? await ctx.profiles.add(
              row.id,
              request.body.candidateId,
              userId,
              SHORTLIST_CANDIDATES_MAX
            )
          : null
        return reply.code(201).send({
          shortlist: {
            id: row.id,
            name: row.name,
            candidates: added === "added" ? 1 : 0,
            updatedAt: row.updated_at,
          },
        })
      } catch (error) {
        if (error instanceof ProfileError && error.reason === "shortlist_limit") {
          return reply.code(409).send({ error: error.reason })
        }
        throw error
      }
    }
  )

  app.get(
    "/recruiter/shortlists/:id",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "One shortlist with its candidates (first name and initial), read live",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({
            shortlist: z.object({
              id: z.string(),
              name: z.string(),
              updatedAt: z.string(),
              candidates: z.array(ShortlistCandidate),
            }),
          }),
          ...denied,
        },
      },
    },
    async (request, reply) => {
      const ctx = await approvedOr(request, reply)
      if (!ctx) return reply
      const row = await ctx.profiles.shortlist(ctx.company.id, request.params.id)
      if (!row) return reply.code(404).send({ error: "not_found" })
      const entries = await ctx.profiles.entries(row.id, request.user!.id)
      return {
        shortlist: {
          id: row.id,
          name: row.name,
          updatedAt: row.updated_at,
          candidates: entries.map(toEntry),
        },
      }
    }
  )

  app.delete(
    "/recruiter/shortlists/:id",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Delete one of the company's shortlists (the candidates aren't told)",
        params: z.object({ id: z.uuid() }),
        response: { 200: z.object({ ok: z.literal(true) }), ...denied },
      },
    },
    async (request, reply) => {
      const ctx = await approvedOr(request, reply)
      if (!ctx) return reply
      if (!(await ctx.profiles.deleteShortlist(ctx.company.id, request.params.id))) {
        return reply.code(404).send({ error: "not_found" })
      }
      return { ok: true as const }
    }
  )

  app.put(
    "/recruiter/shortlists/:id/candidates/:candidateId",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Add a findable candidate to a shortlist (200 a list); adding twice is fine",
        params: z.object({ id: z.uuid(), candidateId: z.uuid() }),
        response: {
          200: z.object({ added: z.boolean() }),
          ...denied,
          409: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await approvedOr(request, reply)
      if (!ctx) return reply
      const result = await ctx.profiles.add(
        request.params.id,
        request.params.candidateId,
        request.user!.id,
        SHORTLIST_CANDIDATES_MAX
      )
      if (result === "not_found") return reply.code(404).send({ error: "not_found" })
      if (result === "full") return reply.code(409).send({ error: "shortlist_full" })
      return { added: result === "added" }
    }
  )

  app.delete(
    "/recruiter/shortlists/:id/candidates/:candidateId",
    {
      preHandler,
      schema: {
        ...doc,
        summary: "Take a candidate off a shortlist",
        params: z.object({ id: z.uuid(), candidateId: z.uuid() }),
        response: { 200: z.object({ ok: z.literal(true) }), ...denied },
      },
    },
    async (request, reply) => {
      const ctx = await approvedOr(request, reply)
      if (!ctx) return reply
      const removed = await ctx.profiles.remove(
        ctx.company.id,
        request.params.id,
        request.params.candidateId
      )
      if (!removed) return reply.code(404).send({ error: "not_found" })
      return { ok: true as const }
    }
  )
}

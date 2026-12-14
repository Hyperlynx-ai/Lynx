import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import { ApplicationStage, ApplyInput } from "../../shared/applications.js"
import {
  InterviewStatus,
  InterviewTrack,
  recruiterIntegrity,
  SCORE_SKILLS,
  Scorecard,
  ScoreStatus,
  verifiedUntil,
} from "../../shared/interviews.js"
import { jobInterviewTaken } from "../interviews/jobs.js"
import { PLAYBACK_SECONDS, type RecordingFiles } from "../interviews/recordings.js"
import type { InterviewRow, InterviewStore } from "../interviews/store.js"
import type { PostingStore } from "../postings/store.js"
import type { RecruiterStore } from "../recruiters/store.js"
import {
  ApplicationError,
  type ApplicantRow,
  type ApplicationRow,
  type ApplicationStore,
  type NotificationRow,
} from "./store.js"

const ErrorResponse = z.object({ error: z.string() })
const Answer = z.object({ question: z.string(), answer: z.string() })

const MyApplication = z.object({
  id: z.string(),
  stage: ApplicationStage,
  withdrawnAt: z.string().nullable(),
  createdAt: z.string(),
  stageChangedAt: z.string().nullable(),
  job: z.object({
    title: z.string(),
    company: z.string(),
    companyLogoUrl: z.string().nullable(),
    /** The job's page while it's open (null once closed). */
    jobId: z.string().nullable(),
    open: z.boolean(),
  }),
})

const Applicant = z.object({
  id: z.string(),
  stage: ApplicationStage,
  withdrawnAt: z.string().nullable(),
  createdAt: z.string(),
  candidate: z.object({
    name: z.string().nullable(),
    location: z.string().nullable(),
    targetRoles: z.array(z.string()),
    experienceLevel: z.string().nullable(),
  }),
})

/**
 * The candidate's latest verification interview they share with recruiters
 * (5.4, ADR 0013): the badge and the scores, never the transcript or coaching.
 */
export const SharedInterview = z.object({
  track: InterviewTrack,
  endedAt: z.string(),
  score: z.number(),
  /** When "Lynx Verified" ends, or null if this interview doesn't give it (any more). */
  verifiedUntil: z.string().nullable(),
  skills: z.array(z.object({ skill: z.string(), label: z.string(), score: z.number() })),
  /** The recording (5.5), when the candidate shares it: a link valid for an hour. */
  recordingUrl: z.string().nullable(),
  /** Proctoring's summary (5.6, owner 2026-12-08): never the flags themselves; null if not proctored. */
  integrity: z.enum(["clear", "minor", "under_review", "cleared"]).nullable(),
})

export function toSharedInterview(
  row: InterviewRow
): Omit<z.infer<typeof SharedInterview>, "recordingUrl"> | null {
  const card = Scorecard.safeParse(row.scorecard)
  const track = InterviewTrack.safeParse(row.track)
  if (!card.success || !track.success || row.score === null || !row.ended_at) return null
  // Flags the Hyperlynx team upheld: the interview isn't shared at all (owner, 2026-12-08).
  if (row.integrity_review === "upheld") return null
  const integrity = { integrity: row.integrity, integrityReview: row.integrity_review }
  const labels: Record<string, string> = SCORE_SKILLS[track.data]
  return {
    track: track.data,
    endedAt: row.ended_at,
    score: row.score,
    verifiedUntil:
      verifiedUntil({
        kind: row.kind,
        status: row.status,
        score: row.score,
        endedAt: row.ended_at,
        ...integrity,
      })?.toISOString() ?? null,
    integrity: recruiterIntegrity(integrity),
    skills: card.data.skills.map((s) => ({
      skill: s.skill,
      label: labels[s.skill] ?? s.skill,
      score: s.score,
    })),
  }
}

const SkillScore = z.object({ skill: z.string(), label: z.string(), score: z.number() })

/**
 * The job interview an application carries (5.7, owner 2026-12-09): the
 * scores and the integrity summary, never the transcript, the coaching or
 * the recording.
 */
const JobInterview = z.object({
  /** "abandoned": it ended early. */
  status: z.enum(["completed", "abandoned"]),
  endedAt: z.string().nullable(),
  durationS: z.number().nullable(),
  /** Lynx scores it when the candidate opens it; "skipped" when too little was said. */
  scoreStatus: ScoreStatus.nullable(),
  score: z.number().nullable(),
  skills: z.array(SkillScore),
  integrity: z.enum(["clear", "minor", "under_review", "cleared"]).nullable(),
})

export function toJobInterview(row: InterviewRow): z.infer<typeof JobInterview> | null {
  if (row.kind !== "job" || (row.status !== "completed" && row.status !== "abandoned")) {
    return null
  }
  // Flags the Hyperlynx team upheld: not shown, as for verification (owner, 2026-12-08).
  if (row.integrity_review === "upheld") return null
  const card = row.score_status === "done" ? Scorecard.safeParse(row.scorecard) : null
  const labels: Record<string, string> = SCORE_SKILLS.job
  return {
    status: row.status,
    endedAt: row.ended_at,
    durationS: row.duration_s,
    scoreStatus: row.score_status,
    score: card?.success ? row.score : null,
    skills: card?.success
      ? card.data.skills.map((s) => ({
          skill: s.skill,
          label: labels[s.skill] ?? s.skill,
          score: s.score,
        }))
      : [],
    integrity: recruiterIntegrity({
      integrity: row.integrity,
      integrityReview: row.integrity_review,
    }),
  }
}

/**
 * The interviews a company sees with an application: the candidate's latest
 * shared verification interview (5.4) and the one for this job (5.7).
 */
export async function applicantInterviews(
  row: Pick<ApplicationRow, "candidate_id" | "interview_id">,
  interviewStore: InterviewStore | undefined
) {
  const shared = (await interviewStore?.sharedVerifications(row.candidate_id)) ?? []
  const jobRow = row.interview_id ? await interviewStore?.get(row.interview_id) : null
  return {
    latest: shared.find((r) => toSharedInterview(r) !== null) ?? null,
    // The database only links the candidate's own interview for this job.
    jobInterview:
      jobRow && jobRow.candidate_id === row.candidate_id ? toJobInterview(jobRow) : null,
  }
}

const ApplicantDetails = Applicant.extend({
  jobTitle: z.string(),
  postingId: z.string(),
  note: z.string().nullable(),
  answers: z.array(Answer),
  contact: z.object({
    email: z.string().nullable(),
    phone: z.string().nullable(),
    phoneIsWhatsapp: z.boolean(),
  }),
  profile: z.object({
    countries: z.array(z.string()),
    educationLevel: z.string().nullable(),
    visaStatus: z.string().nullable(),
    pathways: z.array(z.string()),
  }),
  /** The CV version sent (structured CvData), or null if the candidate deleted it. */
  cv: z
    .object({
      label: z.string().nullable(),
      version: z.number(),
      fileName: z.string().nullable(),
      data: z.unknown(),
    })
    .nullable(),
  history: z.array(
    z.object({
      kind: z.string(),
      stage: z.string().nullable(),
      at: z.string(),
      byCandidate: z.boolean(),
    })
  ),
  /** Lynx's verification interview, when the candidate shares its results (5.4). */
  interview: SharedInterview.nullable(),
  /** The Lynx interview for this job, when it asked for one (5.7). */
  jobInterview: JobInterview.nullable(),
})

const Notification = z.object({
  id: z.string(),
  kind: z.string(),
  title: z.string(),
  body: z.string().nullable(),
  href: z.string().nullable(),
  read: z.boolean(),
  createdAt: z.string(),
})

const toApplicant = (r: ApplicantRow): z.infer<typeof Applicant> => ({
  id: r.id,
  stage: r.stage,
  withdrawnAt: r.withdrawn_at,
  createdAt: r.created_at,
  candidate: {
    name: r.candidate.full_name,
    location: r.candidate.current_location,
    targetRoles: r.candidate.target_roles,
    experienceLevel: r.candidate.experience_level,
  },
})

const toNotification = (n: NotificationRow): z.infer<typeof Notification> => ({
  id: n.id,
  kind: n.kind,
  title: n.title,
  body: n.body,
  href: n.href,
  read: n.read_at !== null,
  createdAt: n.created_at,
})

const APPLY_ERRORS = {
  not_a_candidate: 403,
  job_not_open: 409,
  cv_not_yours: 422,
  answers_mismatch: 422,
  already_applied: 409,
  interview_required: 409,
} as const

type ApplicationRoutesOptions = {
  requireUser: preHandlerHookHandler
  requireCandidate: preHandlerHookHandler
  requireRecruiter: preHandlerHookHandler
  applicationStore: ApplicationStore | undefined
  recruiterStore: RecruiterStore | undefined
  postingStore: PostingStore | undefined
  /** For shared interview results (5.4). */
  interviewStore?: InterviewStore | undefined
  /** For a shared interview recording (5.5). */
  recordingFiles?: RecordingFiles | undefined
}

/** Applying, the candidate's tracker, the recruiter's pipeline and notifications (chunk 4.3). */
export const applicationRoutes: FastifyPluginAsyncZod<ApplicationRoutesOptions> = async (
  app,
  {
    requireUser,
    requireCandidate,
    requireRecruiter,
    applicationStore,
    recruiterStore,
    postingStore,
    interviewStore,
    recordingFiles,
  }
) => {
  const candidateOnly = [requireUser, requireCandidate]
  const recruiterOnly = [requireUser, requireRecruiter]

  /** A playback link for a verification interview's recording the candidate shares (5.5). */
  async function sharedRecording(row: InterviewRow) {
    if (!row.share_recording || row.recording_status !== "ready" || !row.recording_path) {
      return null
    }
    return (await recordingFiles?.playbackUrl(row.recording_path, PLAYBACK_SECONDS)) ?? null
  }
  const candidateDoc = { tags: ["candidate"], security: [{ bearer: [] }] }
  const recruiterDoc = { tags: ["recruiter"], security: [{ bearer: [] }] }
  const unavailable = { error: "database_not_configured" }
  const logoUrl = (path: string | null) =>
    path && recruiterStore ? recruiterStore.logoUrl(path) : null

  /** The caller's approved company, or a reply (pending companies see no candidates). */
  async function approvedCompanyOr(request: FastifyRequest, reply: FastifyReply) {
    if (!applicationStore || !recruiterStore || !postingStore) {
      void reply.code(503).send(unavailable)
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
    return { company, applications: applicationStore, postings: postingStore }
  }

  // Candidates ----------------------------------------------------------------

  app.get(
    "/me/applications/apply/:jobId",
    {
      preHandler: candidateOnly,
      schema: {
        ...candidateDoc,
        summary:
          "What applying to an affiliated job needs: questions, CV versions, any earlier application",
        params: z.object({ jobId: z.uuid() }),
        response: {
          200: z.object({
            job: z.object({
              title: z.string(),
              company: z.string(),
              screeningQuestions: z.array(z.string()),
              requireInterview: z.boolean(),
              open: z.boolean(),
            }),
            cvVersions: z.array(
              z.object({
                id: z.string(),
                label: z.string(),
                createdAt: z.string(),
                usedForMatching: z.boolean(),
              })
            ),
            existing: z
              .object({
                id: z.string(),
                stage: ApplicationStage,
                createdAt: z.string(),
                withdrawn: z.boolean(),
              })
              .nullable(),
            /** The candidate's newest Lynx interview for this job (5.7), or null. */
            jobInterview: z
              .object({
                id: z.string(),
                status: InterviewStatus,
                /** It counts for the application (it started and ended). */
                taken: z.boolean(),
              })
              .nullable(),
          }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!applicationStore) return reply.code(503).send(unavailable)
      const userId = request.user!.id
      const ctx = await applicationStore.applyContext(userId, request.params.jobId)
      if (!ctx) return reply.code(404).send({ error: "not_found" })
      const taken = (await interviewStore?.jobInterview(userId, ctx.posting.id)) ?? null
      return {
        job: {
          title: ctx.posting.title,
          company: ctx.posting.company_name,
          screeningQuestions: ctx.posting.screening_questions,
          requireInterview: ctx.posting.require_interview,
          open: ctx.posting.open,
        },
        cvVersions: ctx.cv_versions.map((v) => ({
          id: v.id,
          label: v.label ? `${v.label} (${v.file_name})` : `${v.file_name}, version ${v.version}`,
          createdAt: v.created_at,
          usedForMatching: v.id === ctx.matching_cv_version_id,
        })),
        existing: ctx.existing
          ? {
              id: ctx.existing.id,
              stage: ctx.existing.stage,
              createdAt: ctx.existing.created_at,
              withdrawn: ctx.existing.withdrawn_at !== null,
            }
          : null,
        jobInterview: taken
          ? { id: taken.id, status: taken.status, taken: jobInterviewTaken(taken) }
          : null,
      }
    }
  )

  app.post(
    "/me/applications",
    {
      preHandler: candidateOnly,
      schema: {
        ...candidateDoc,
        summary:
          "Apply to an affiliated job (shares the profile, contact details and the CV with the company)",
        body: ApplyInput,
        response: {
          201: z.object({ id: z.string() }),
          403: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
          422: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!applicationStore) return reply.code(503).send(unavailable)
      const { jobId, cvVersionId, answers, note } = request.body
      const ctx = await applicationStore.applyContext(request.user!.id, jobId)
      if (!ctx) return reply.code(404).send({ error: "not_found" })
      try {
        const id = await applicationStore.create(
          request.user!.id,
          ctx.posting.id,
          cvVersionId,
          answers,
          note || null
        )
        return reply.code(201).send({ id })
      } catch (error) {
        if (!(error instanceof ApplicationError)) throw error
        return reply.code(APPLY_ERRORS[error.reason]).send({ error: error.reason })
      }
    }
  )

  app.get(
    "/me/applications",
    {
      preHandler: candidateOnly,
      schema: {
        ...candidateDoc,
        summary: "The candidate's applications, newest first",
        response: {
          200: z.object({ applications: z.array(MyApplication) }),
          403: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!applicationStore) return reply.code(503).send(unavailable)
      const rows = await applicationStore.listForCandidate(request.user!.id)
      return {
        applications: rows.map((r) => ({
          id: r.id,
          stage: r.stage,
          withdrawnAt: r.withdrawn_at,
          createdAt: r.created_at,
          stageChangedAt: r.stage_changed_at,
          job: {
            title: r.job.title,
            company: r.job.company_name,
            companyLogoUrl: logoUrl(r.job.company_logo_path),
            jobId: r.job.status === "published" ? r.job.job_id : null,
            open: r.job.status === "published",
          },
        })),
      }
    }
  )

  app.post(
    "/me/applications/:id/withdraw",
    {
      preHandler: candidateOnly,
      schema: {
        ...candidateDoc,
        summary: "Withdraw an application (while it's new or shortlisted)",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({ ok: z.literal(true) }),
          403: ErrorResponse,
          409: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!applicationStore) return reply.code(503).send(unavailable)
      if (!(await applicationStore.withdraw(request.user!.id, request.params.id))) {
        return reply.code(409).send({ error: "cannot_withdraw" })
      }
      return { ok: true as const }
    }
  )

  // Recruiters ----------------------------------------------------------------

  app.get(
    "/recruiter/jobs/:id/applications",
    {
      preHandler: recruiterOnly,
      schema: {
        ...recruiterDoc,
        summary: "A job's applicants (approved companies only)",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({
            job: z.object({ id: z.string(), title: z.string(), status: z.string() }),
            applications: z.array(Applicant),
          }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await approvedCompanyOr(request, reply)
      if (!ctx) return reply
      const posting = await ctx.postings.get(ctx.company.id, request.params.id)
      if (!posting) return reply.code(404).send({ error: "not_found" })
      const rows = await ctx.applications.listForPosting(ctx.company.id, posting.id)
      return {
        job: { id: posting.id, title: posting.title, status: posting.status },
        applications: rows.map(toApplicant),
      }
    }
  )

  app.get(
    "/recruiter/applications/:id",
    {
      preHandler: recruiterOnly,
      schema: {
        ...recruiterDoc,
        summary: "One applicant: profile, contact details, the CV sent, answers and history",
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({ application: ApplicantDetails }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await approvedCompanyOr(request, reply)
      if (!ctx) return reply
      const row = await ctx.applications.getForCompany(ctx.company.id, request.params.id)
      if (!row) return reply.code(404).send({ error: "not_found" })
      const { latest, jobInterview } = await applicantInterviews(row, interviewStore)
      const interview = latest
        ? { ...toSharedInterview(latest)!, recordingUrl: await sharedRecording(latest) }
        : null
      return {
        application: {
          ...toApplicant(row),
          jobTitle: row.posting_title,
          postingId: row.posting_id,
          note: row.note,
          answers: row.answers,
          contact: {
            email: row.candidate_details.email,
            phone: row.candidate_details.phone,
            phoneIsWhatsapp: row.candidate_details.phone_is_whatsapp,
          },
          profile: {
            countries: row.candidate_details.countries,
            educationLevel: row.candidate_details.education_level,
            visaStatus: row.candidate_details.visa_status,
            pathways: row.candidate_details.pathways,
          },
          cv: row.cv
            ? {
                label: row.cv.label,
                version: row.cv.version,
                fileName: row.cv.file_name,
                data: row.cv.data,
              }
            : null,
          history: row.events.map((e) => ({
            kind: e.kind,
            stage: e.stage,
            at: e.created_at,
            byCandidate: e.by_candidate,
          })),
          interview,
          jobInterview,
        },
      }
    }
  )

  app.post(
    "/recruiter/applications/:id/stage",
    {
      preHandler: recruiterOnly,
      config: { sendsEmail: true },
      schema: {
        ...recruiterDoc,
        summary: "Move an applicant to another stage (the candidate is notified)",
        params: z.object({ id: z.uuid() }),
        body: z.object({ stage: ApplicationStage }),
        response: {
          200: z.object({ id: z.string(), stage: ApplicationStage }),
          403: ErrorResponse,
          404: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const ctx = await approvedCompanyOr(request, reply)
      if (!ctx) return reply
      const row = await ctx.applications.setStage(
        ctx.company.id,
        request.params.id,
        request.body.stage,
        request.user!.id
      )
      if (!row) return reply.code(404).send({ error: "not_found" })
      return { id: row.id, stage: row.stage }
    }
  )

  // Notifications (any signed-in user) -----------------------------------------

  app.get(
    "/me/notifications",
    {
      preHandler: requireUser,
      schema: {
        summary: "The signed-in user's latest notifications",
        tags: ["account"],
        security: [{ bearer: [] }],
        response: {
          200: z.object({ notifications: z.array(Notification), unread: z.number() }),
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (!applicationStore) return reply.code(503).send(unavailable)
      const [rows, unread] = await Promise.all([
        applicationStore.notifications(request.user!.id, 50),
        applicationStore.unreadCount(request.user!.id),
      ])
      return { notifications: rows.map(toNotification), unread }
    }
  )

  app.get(
    "/me/notifications/unread",
    {
      preHandler: requireUser,
      schema: {
        summary: "How many notifications are unread (for the bell)",
        tags: ["account"],
        security: [{ bearer: [] }],
        response: { 200: z.object({ unread: z.number() }), 503: ErrorResponse },
      },
    },
    async (request, reply) => {
      if (!applicationStore) return reply.code(503).send(unavailable)
      return { unread: await applicationStore.unreadCount(request.user!.id) }
    }
  )

  app.post(
    "/me/notifications/read",
    {
      preHandler: requireUser,
      schema: {
        summary: "Mark every notification as read",
        tags: ["account"],
        security: [{ bearer: [] }],
        response: { 200: z.object({ ok: z.literal(true) }), 503: ErrorResponse },
      },
    },
    async (request, reply) => {
      if (!applicationStore) return reply.code(503).send(unavailable)
      await applicationStore.markAllRead(request.user!.id)
      return { ok: true as const }
    }
  )
}

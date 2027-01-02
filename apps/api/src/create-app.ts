import swagger from "@fastify/swagger"
import type { SupabaseClient } from "@supabase/supabase-js"
import Fastify, {
  type FastifyInstance,
  type FastifyRequest,
  type FastifyServerOptions,
} from "fastify"
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod"

import { readEnv, type Env } from "./env.js"
import { inBackground } from "./lib/background.js"
import { createSupabaseAdmin } from "./lib/supabase-admin.js"
import { createSupabaseForUser } from "./lib/supabase-user.js"
import { createAiClient, type AiClient } from "./modules/ai/client.js"
import { adminRoutes } from "./modules/admin/routes.js"
import { makeRequireUser } from "./modules/auth/plugin.js"
import { makeRequireRole } from "./modules/auth/require-role.js"
import { createTokenVerifier, type VerifyToken } from "./modules/auth/verify-token.js"
import { candidateRoutes } from "./modules/candidates/routes.js"
import { createSupabaseCandidateStore, type CandidateStore } from "./modules/candidates/store.js"
import { adminCustomerRoutes } from "./modules/customers/admin-routes.js"
import { customerRoutes } from "./modules/customers/routes.js"
import {
  createOpenSheetsReader,
  createSheetsReader,
  type SheetsReader,
} from "./modules/customers/sheets.js"
import { createSupabaseCustomerStore, type CustomerStore } from "./modules/customers/store.js"
import { emailRoutes } from "./modules/emails/routes.js"
import { createResendSender, type SendEmail } from "./modules/emails/resend.js"
import { createEmailer, emailConfig, webUrl } from "./modules/emails/service.js"
import { createSupabaseEmailStore, type EmailStore } from "./modules/emails/store.js"
import { cvEditRoutes } from "./modules/cvs/edit-routes.js"
import { cvRoutes } from "./modules/cvs/routes.js"
import { factRoutes } from "./modules/facts/routes.js"
import { createSupabaseFactStore, type FactStore } from "./modules/facts/store.js"
import { exportRoutes } from "./modules/me/export.js"
import { sourceRoutes } from "./modules/sources/routes.js"
import { opportunityRoutes } from "./modules/opportunities/routes.js"
import {
  createSupabaseOpportunityStore,
  type OpportunityStore,
} from "./modules/opportunities/store.js"
import { companyRoutes } from "./modules/sources/companies.js"
import { createWorkflowDispatcher, type DispatchRun } from "./modules/sources/dispatch.js"
import {
  type CompanyStore,
  createSupabaseCompanyStore,
  createSupabaseSourceStore,
  type SourceStore,
} from "./modules/sources/store.js"
import { createSupabaseCvStore, type CvStore } from "./modules/cvs/store.js"
import { adminRecruiterRoutes } from "./modules/recruiters/admin-routes.js"
import { recruiterRoutes } from "./modules/recruiters/routes.js"
import { createSupabaseRecruiterStore, type RecruiterStore } from "./modules/recruiters/store.js"
import { applicationRoutes } from "./modules/applications/routes.js"
import {
  type ApplicationStore,
  createSupabaseApplicationStore,
} from "./modules/applications/store.js"
import { createLiveKitGateway, type LiveKitGateway } from "./modules/interviews/livekit.js"
import { adminInterviewRoutes } from "./modules/interviews/admin-routes.js"
import { createSupabaseSnapshotFiles, type SnapshotFiles } from "./modules/interviews/proctoring.js"
import {
  createSupabaseRecordingFiles,
  type RecordingFiles,
} from "./modules/interviews/recordings.js"
import { interviewCallbackUrl, interviewRoutes } from "./modules/interviews/routes.js"
import { createSupabaseInterviewStore, type InterviewStore } from "./modules/interviews/store.js"
import { postingRoutes } from "./modules/postings/routes.js"
import { searchRoutes } from "./modules/search/routes.js"
import { createSupabaseSearchStore, type SearchStore } from "./modules/search/store.js"
import { candidateProfileRoutes } from "./modules/candidate-profiles/routes.js"
import {
  type CandidateProfileStore,
  createSupabaseCandidateProfileStore,
} from "./modules/candidate-profiles/store.js"
import { createSupabasePostingStore, type PostingStore } from "./modules/postings/store.js"
import { healthRoutes } from "./modules/health/routes.js"
import { adminIntakeRoutes } from "./modules/intake/admin-routes.js"
import { intakeRoutes } from "./modules/intake/routes.js"
import { createSupabaseIntakeStore, type IntakeStore } from "./modules/intake/store.js"
import { candidateArea } from "./modules/lynx/candidate.js"
import { adminResultRoutes } from "./modules/results/admin-routes.js"
import { createSupabaseResultStore, type ResultStore } from "./modules/results/store.js"
import { recruiterArea } from "./modules/lynx/recruiter.js"
import { lynxRoutes } from "./modules/lynx/routes.js"
import { createSupabaseLynxStore, type LynxStore } from "./modules/lynx/store.js"
import { meRoutes } from "./modules/me/routes.js"

/** Fastify options for this API (used by server.ts and buildApp). */
export function serverOptions(env: Env): FastifyServerOptions {
  return {
    logger:
      env.NODE_ENV === "test"
        ? false
        : {
            level: env.LOG_LEVEL,
            // Never log IP addresses or headers: they are personal data (PRIV-02).
            serializers: {
              req: (req) => ({ method: req.method, url: req.url }),
            },
          },
  }
}

/** External services, replaceable in tests. */
export type AppDeps = {
  verifyToken?: VerifyToken
  supabaseAdmin?: SupabaseClient
  aiClient?: AiClient
  /** CV data access acting as the request's user. */
  cvStoreFor?: (request: FastifyRequest) => CvStore | undefined
  /** Candidate profile and consents, acting as the request's user. */
  candidateStoreFor?: (request: FastifyRequest) => CandidateStore | undefined
  /** What Lynx knows about the candidate, acting as the request's user. */
  factStoreFor?: (request: FastifyRequest) => FactStore | undefined
  /** Job sources for the admin console (admin client). */
  sourceStore?: SourceStore
  /** Company job boards for the ATS sources (admin client). */
  companyStore?: CompanyStore
  /** The candidate's opportunities feed, acting as the request's user. */
  opportunityStoreFor?: (request: FastifyRequest) => OpportunityStore | undefined
  /** Starts the ingestion workflow for "Run now" (optional). */
  dispatchRun?: DispatchRun
  /** Recruiter companies, members and invites (admin client; routes check access). */
  recruiterStore?: RecruiterStore
  /** Recruiters' job postings (admin client; routes check the company). */
  postingStore?: PostingStore
  /** Applications and notifications (admin client; routes check the caller). */
  applicationStore?: ApplicationStore
  /** Interviews (admin client; routes check the candidate or the agent's key). */
  interviewStore?: InterviewStore
  /** LiveKit Cloud: dispatching the interview agent and candidate tokens. */
  liveKit?: LiveKitGateway
  /** Interview recordings in Storage (5.5). */
  recordingFiles?: RecordingFiles
  /** Proctoring snapshots in Storage (5.6). */
  snapshotFiles?: SnapshotFiles
  /** Recruiters' candidate searches (admin client; routes check the company). */
  searchStore?: SearchStore
  /** Full candidate profiles, shortlists and invitations (admin client; routes check the company). */
  profileStore?: CandidateProfileStore
  /** Chats with Lynx (admin client; routes pass the signed-in user). */
  lynxStore?: LynxStore
  /** The email queue and people's choices (admin client; routes check the caller). */
  emailStore?: EmailStore
  /** Sends one email (Resend). */
  sendEmail?: SendEmail
  /** Customers of the Academy and partners' lists (admin client; routes check for an admin). */
  customerStore?: CustomerStore
  /** Intake forms (admin client; routes pass the signed-in user or check for an admin). */
  intakeStore?: IntakeStore
  /** Drafts of customers' results (admin client; routes check for an admin). */
  resultStore?: ResultStore
  /** Reads partners' Google Sheets. */
  sheets?: SheetsReader
}

function defaultDeps(env: Env): AppDeps {
  /** Supabase client acting as the signed-in user (row-level security applies). */
  const userDb = (request: FastifyRequest) =>
    env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY && request.accessToken
      ? createSupabaseForUser(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, request.accessToken)
      : undefined
  const supabaseAdmin =
    env.SUPABASE_URL && env.SUPABASE_SECRET_KEY
      ? createSupabaseAdmin(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY)
      : undefined
  return {
    verifyToken: env.SUPABASE_URL ? createTokenVerifier(env.SUPABASE_URL) : undefined,
    supabaseAdmin,
    sourceStore: supabaseAdmin ? createSupabaseSourceStore(supabaseAdmin) : undefined,
    companyStore: supabaseAdmin ? createSupabaseCompanyStore(supabaseAdmin) : undefined,
    recruiterStore: supabaseAdmin ? createSupabaseRecruiterStore(supabaseAdmin) : undefined,
    postingStore: supabaseAdmin ? createSupabasePostingStore(supabaseAdmin) : undefined,
    applicationStore: supabaseAdmin ? createSupabaseApplicationStore(supabaseAdmin) : undefined,
    interviewStore: supabaseAdmin ? createSupabaseInterviewStore(supabaseAdmin) : undefined,
    recordingFiles: supabaseAdmin ? createSupabaseRecordingFiles(supabaseAdmin) : undefined,
    snapshotFiles: supabaseAdmin ? createSupabaseSnapshotFiles(supabaseAdmin) : undefined,
    searchStore: supabaseAdmin ? createSupabaseSearchStore(supabaseAdmin) : undefined,
    profileStore: supabaseAdmin ? createSupabaseCandidateProfileStore(supabaseAdmin) : undefined,
    lynxStore: supabaseAdmin ? createSupabaseLynxStore(supabaseAdmin) : undefined,
    emailStore: supabaseAdmin ? createSupabaseEmailStore(supabaseAdmin) : undefined,
    sendEmail: env.RESEND_API_KEY ? createResendSender(env.RESEND_API_KEY) : undefined,
    customerStore: supabaseAdmin ? createSupabaseCustomerStore(supabaseAdmin) : undefined,
    intakeStore: supabaseAdmin ? createSupabaseIntakeStore(supabaseAdmin) : undefined,
    resultStore: supabaseAdmin ? createSupabaseResultStore(supabaseAdmin) : undefined,
    sheets: createSheetsReader(env.GOOGLE_SHEETS_KEY) ?? createOpenSheetsReader(),
    liveKit:
      env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET
        ? createLiveKitGateway(env.LIVEKIT_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET)
        : undefined,
    // Deployed only: production writes to production, PR previews to staging.
    dispatchRun:
      env.GITHUB_DISPATCH_TOKEN && env.VERCEL_ENV && env.VERCEL_ENV !== "development"
        ? createWorkflowDispatcher({
            token: env.GITHUB_DISPATCH_TOKEN,
            repository: `${env.VERCEL_GIT_REPO_OWNER ?? "Hyperlynx-ai"}/${env.VERCEL_GIT_REPO_SLUG ?? "Lynx"}`,
            target: env.VERCEL_ENV === "production" ? "production" : "staging",
          })
        : undefined,
    aiClient: createAiClient({
      baseUrl: env.AI_SERVICE_URL,
      token: env.AI_SERVICE_TOKEN,
      supabaseAdmin,
    }),
    cvStoreFor: (request) => {
      const db = userDb(request)
      return db ? createSupabaseCvStore(db, request.user!.id) : undefined
    },
    candidateStoreFor: (request) => {
      const db = userDb(request)
      return db ? createSupabaseCandidateStore(db, request.user!.id) : undefined
    },
    factStoreFor: (request) => {
      const db = userDb(request)
      return db ? createSupabaseFactStore(db, request.user!.id) : undefined
    },
    opportunityStoreFor: (request) => {
      const db = userDb(request)
      return db ? createSupabaseOpportunityStore(db, request.user!.id) : undefined
    },
  }
}

/**
 * Registers plugins and every module on a Fastify instance. Each feature lives
 * in src/modules/<name>/ and is registered here.
 */
export async function configureApp(instance: FastifyInstance, env: Env, deps?: AppDeps) {
  const app = instance.withTypeProvider<ZodTypeProvider>()
  const none = () => undefined
  const {
    verifyToken,
    supabaseAdmin,
    aiClient,
    cvStoreFor = none,
    candidateStoreFor = none,
    factStoreFor = none,
    opportunityStoreFor = none,
    sourceStore,
    companyStore,
    dispatchRun,
    recruiterStore,
    postingStore,
    applicationStore,
    interviewStore,
    liveKit,
    recordingFiles,
    snapshotFiles,
    searchStore,
    profileStore,
    lynxStore,
    emailStore,
    sendEmail,
    customerStore,
    intakeStore,
    resultStore,
    sheets,
  } = deps ?? defaultDeps(env)

  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)

  await app.register(swagger, {
    openapi: {
      info: { title: "Hyperlynx API", version: "0.1.0" },
      components: {
        securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
      },
    },
    transform: jsonSchemaTransform,
  })

  app.decorate("env", env)
  const requireUser = makeRequireUser(verifyToken)
  const requireAdmin = makeRequireRole(supabaseAdmin)("admin")
  const requireCandidate = makeRequireRole(supabaseAdmin)("candidate")
  const requireRecruiter = makeRequireRole(supabaseAdmin)("recruiter")

  const sending = emailConfig(env)
  const emailer =
    sending && emailStore && sendEmail
      ? createEmailer({ store: emailStore, send: sendEmail, config: sending })
      : null
  // Routes that cause an event marked `config: { sendsEmail: true }` send what
  // the database just queued, after the answer (ADR 0016). The hourly job
  // sends whatever this misses.
  app.addHook("onSend", async (request, reply) => {
    if (!emailer || !request.routeOptions.config.sendsEmail || reply.statusCode >= 300) return
    inBackground(
      emailer
        .deliver(request.log, { max: 20 })
        .catch((error) => request.log.error({ err: error }, "emails not delivered"))
    )
  })

  await app.register(healthRoutes)
  await app.register(meRoutes, { requireUser, supabaseAdmin })
  await app.register(adminRoutes, { requireUser, requireAdmin, supabaseAdmin, aiClient })
  await app.register(cvRoutes, {
    requireUser,
    requireCandidate,
    cvStoreFor,
    factStoreFor,
    candidateStoreFor,
    aiClient,
  })
  await app.register(candidateRoutes, {
    requireUser,
    requireCandidate,
    candidateStoreFor,
    cvStoreFor,
    dispatchRun,
  })
  await app.register(factRoutes, { requireUser, requireCandidate, factStoreFor, aiClient })
  await app.register(sourceRoutes, { requireUser, requireAdmin, sourceStore, dispatchRun })
  await app.register(companyRoutes, { requireUser, requireAdmin, companyStore })
  await app.register(cvEditRoutes, {
    requireUser,
    requireCandidate,
    cvStoreFor,
    candidateStoreFor,
    factStoreFor,
    aiClient,
  })
  await app.register(exportRoutes, {
    requireUser,
    requireCandidate,
    supabaseAdmin,
    cvStoreFor,
    candidateStoreFor,
    factStoreFor,
    lynxStore,
    emailStore,
    customerStore,
    intakeStore,
  })
  await app.register(emailRoutes, {
    requireUser,
    requireAdmin,
    emailStore,
    emailer,
    linkSecret: env.EMAIL_LINK_SECRET,
    cronSecret: env.CRON_SECRET,
    webUrl: webUrl(env),
  })
  await app.register(customerRoutes, {
    requireUser,
    requireCandidate,
    customerStore,
    sheets,
    linkSecret: env.EMAIL_LINK_SECRET,
    cronSecret: env.CRON_SECRET,
  })
  await app.register(intakeRoutes, { requireUser, requireCandidate, intakeStore, aiClient })
  await app.register(adminIntakeRoutes, { requireUser, requireAdmin, intakeStore, customerStore })
  await app.register(adminResultRoutes, { requireUser, requireAdmin, resultStore, intakeStore })
  await app.register(adminCustomerRoutes, {
    requireUser,
    requireAdmin,
    customerStore,
    intakeStore,
    sheets,
    linkSecret: env.EMAIL_LINK_SECRET,
    webUrl: webUrl(env),
  })
  await app.register(lynxRoutes, {
    requireUser,
    requireRole: requireCandidate,
    lynxStore,
    aiClient,
    area: candidateArea({
      candidateStoreFor,
      factStoreFor,
      opportunityStoreFor,
      cvStoreFor,
      interviewStore,
    }),
  })
  await app.register(lynxRoutes, {
    prefix: "/recruiter",
    requireUser,
    requireRole: requireRecruiter,
    lynxStore,
    aiClient,
    area: recruiterArea({
      recruiterStore,
      postingStore,
      applicationStore,
      searchStore,
      interviewStore,
    }),
  })

  await app.register(opportunityRoutes, {
    requireUser,
    requireCandidate,
    opportunityStoreFor,
    postingStore,
    recruiterStore,
  })
  await app.register(recruiterRoutes, { requireUser, requireRecruiter, recruiterStore, emailer })
  await app.register(adminRecruiterRoutes, { requireUser, requireAdmin, recruiterStore })
  await app.register(applicationRoutes, {
    requireUser,
    requireCandidate,
    requireRecruiter,
    applicationStore,
    recruiterStore,
    postingStore,
    interviewStore,
    recordingFiles,
  })
  await app.register(interviewRoutes, {
    requireUser,
    requireCandidate,
    interviewStore,
    liveKit,
    aiClient,
    callbackUrl: interviewCallbackUrl(env),
    recordingFiles,
    snapshotFiles,
    cronSecret: env.CRON_SECRET,
  })
  await app.register(adminInterviewRoutes, {
    requireUser,
    requireAdmin,
    interviewStore,
    recordingFiles,
    snapshotFiles,
  })
  await app.register(postingRoutes, {
    requireUser,
    requireRecruiter,
    recruiterStore,
    postingStore,
    aiClient,
  })

  await app.register(searchRoutes, {
    requireUser,
    requireRecruiter,
    recruiterStore,
    postingStore,
    searchStore,
    aiClient,
  })
  await app.register(candidateProfileRoutes, {
    requireUser,
    requireRecruiter,
    recruiterStore,
    postingStore,
    profileStore,
    interviewStore,
    recordingFiles,
  })

  app.get("/openapi.json", { schema: { hide: true } }, async () => app.swagger())

  return app
}

/** Builds the app without starting it: for tests and the OpenAPI export. */
export async function buildApp(env: Env = readEnv(), deps?: AppDeps) {
  return configureApp(Fastify(serverOptions(env)), env, deps)
}

declare module "fastify" {
  interface FastifyInstance {
    env: Env
  }
  interface FastifyContextConfig {
    /** The route causes an event that is also emailed (ADR 0016). */
    sendsEmail?: boolean
  }
}

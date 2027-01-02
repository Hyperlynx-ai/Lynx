import type { SupabaseClient } from "@supabase/supabase-js"
import type { FastifyRequest, preHandlerHookHandler } from "fastify"
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod"
import { z } from "zod"

import type { CustomerStore } from "../customers/store.js"
import { toCandidate } from "../candidates/routes.js"
import type { CandidateStore } from "../candidates/store.js"
import type { CvStore } from "../cvs/store.js"
import { toLogEntry } from "../emails/routes.js"
import { emailChoices } from "../emails/service.js"
import type { EmailStore } from "../emails/store.js"
import { toFact } from "../facts/routes.js"
import type { FactStore } from "../facts/store.js"
import type { IntakeStore } from "../intake/store.js"
import type { LynxStore } from "../lynx/store.js"

const ErrorResponse = z.object({ error: z.string() })

const ExportResponse = z.object({
  format: z.literal("hyperlynx-export-v1"),
  exportedAt: z.string(),
  account: z.object({
    id: z.string(),
    email: z.string().nullable(),
    role: z.string().nullable(),
    fullName: z.string().nullable(),
  }),
  candidate: z.unknown(),
  consents: z.array(z.unknown()),
  cvs: z.array(z.unknown()),
  facts: z.array(z.unknown()),
  lynxChats: z.array(z.unknown()),
  /** Which emails they get, and which we sent in the last 180 days. */
  emails: z.object({
    choices: z.array(z.unknown()),
    sent: z.array(z.unknown()),
    /** The jobs in them, and the tip in each newsletter. */
    jobs: z.array(z.unknown()),
    tips: z.array(z.unknown()),
  }),
  /** Their places in the Academy's programmes, and the channel they came through. */
  programmes: z.array(z.unknown()),
  /** Their intake forms, with what Lynx read in their LinkedIn profile. */
  intakeForms: z.array(z.unknown()),
  cameFrom: z.string().nullable(),
})

type ExportOptions = {
  requireUser: preHandlerHookHandler
  requireCandidate: preHandlerHookHandler
  supabaseAdmin: SupabaseClient | undefined
  cvStoreFor: (request: FastifyRequest) => CvStore | undefined
  candidateStoreFor: (request: FastifyRequest) => CandidateStore | undefined
  factStoreFor: (request: FastifyRequest) => FactStore | undefined
  lynxStore: LynxStore | undefined
  emailStore: EmailStore | undefined
  customerStore: CustomerStore | undefined
  intakeStore: IntakeStore | undefined
}

/**
 * "Download my data" (policy PRIV-05): everything stored about the candidate
 * as one JSON document. CV files themselves are downloaded from the CV page.
 */
export const exportRoutes: FastifyPluginAsyncZod<ExportOptions> = async (app, options) => {
  app.get(
    "/me/export",
    {
      preHandler: [options.requireUser, options.requireCandidate],
      schema: {
        summary: "Everything stored about the signed-in candidate, as JSON",
        tags: ["account"],
        security: [{ bearer: [] }],
        response: { 200: ExportResponse, 403: ErrorResponse, 503: ErrorResponse },
      },
    },
    async (request, reply) => {
      const cvs = options.cvStoreFor(request)
      const candidates = options.candidateStoreFor(request)
      const facts = options.factStoreFor(request)
      const { lynxStore, emailStore, customerStore, intakeStore } = options
      if (
        !cvs ||
        !candidates ||
        !facts ||
        !options.supabaseAdmin ||
        !lynxStore ||
        !emailStore ||
        !customerStore ||
        !intakeStore
      ) {
        return reply.code(503).send({ error: "database_not_configured" })
      }
      const user = request.user!
      const [
        profile,
        candidate,
        consents,
        files,
        factRows,
        chats,
        settings,
        sent,
        content,
        customer,
        forms,
      ] = await Promise.all([
        options.supabaseAdmin
          .from("profiles")
          .select("role, full_name")
          .eq("id", user.id)
          .maybeSingle(),
        candidates.get(),
        candidates.listConsents(),
        cvs.listCvs(),
        facts.list(),
        lynxStore.exportChats(user.id),
        emailStore.settings(user.id),
        emailStore.sentTo(user.id),
        emailStore.emailedContent(user.id),
        customerStore.exportFor(user.id),
        intakeStore.exportFor(user.id),
      ])
      if (profile.error) throw profile.error

      const cvExport = await Promise.all(
        files.map(async (file) => {
          const summaries = await cvs.listVersions(file.id)
          const versions = await Promise.all(
            summaries.map((v) => cvs.getVersion(file.id, v.version))
          )
          return {
            fileName: file.file_name,
            mediaType: file.media_type,
            sizeBytes: file.size_bytes,
            status: file.status,
            uploadedAt: file.created_at,
            versions: versions.filter(Boolean).map((v) => ({
              version: v!.version,
              source: v!.source,
              label: v!.label,
              createdAt: v!.created_at,
              data: v!.data,
            })),
          }
        })
      )

      void reply.header(
        "Content-Disposition",
        `attachment; filename="hyperlynx-data-${new Date().toISOString().slice(0, 10)}.json"`
      )
      return {
        format: "hyperlynx-export-v1" as const,
        exportedAt: new Date().toISOString(),
        account: {
          id: user.id,
          email: user.email,
          role: (profile.data?.role as string | undefined) ?? null,
          fullName: (profile.data?.full_name as string | null | undefined) ?? null,
        },
        candidate: candidate ? toCandidate(candidate) : null,
        consents: consents.map((c) => ({
          kind: c.kind,
          granted: c.granted,
          wordingVersion: c.text_version,
          at: c.created_at,
        })),
        cvs: cvExport,
        facts: factRows.map(toFact),
        lynxChats: chats.map((chat) => ({
          title: chat.title,
          createdAt: chat.created_at,
          messages: chat.messages.map((m) => ({
            from: m.role === "user" ? "you" : "lynx",
            text: m.content,
            cards: m.cards,
            at: m.created_at,
          })),
        })),
        emails: {
          choices: settings ? emailChoices(settings) : [],
          sent: sent.map(toLogEntry).map(({ kind, status, createdAt, sentAt }) => ({
            kind,
            status,
            createdAt,
            sentAt,
          })),
          jobs: content.jobs.map((j) => ({ jobId: j.job_id, sentAt: j.sent_at })),
          tips: content.tips.map((t) => ({ issue: t.issue_date, about: t.about, tip: t.title })),
        },
        programmes: customer.places.map((place) => ({
          programme: place.programme_id,
          status: place.status,
          name: place.name,
          email: place.email,
          phone: place.phone,
          paymentRef: place.payment_ref,
          paidAt: place.paid_at,
          note: place.note,
          joinedAt: place.joined_at,
        })),
        intakeForms: forms.map((form) => ({
          status: form.status,
          answers: form.answers,
          linkedinFile: form.linkedin_name,
          linkedinProfile: form.linkedin_data,
          cvSent: form.cv_data,
          mayContact: form.may_contact,
          consentedAt: form.consented_at,
          submittedAt: form.submitted_at,
          dueAt: form.due_at,
          questions: form.questions.map((q) => ({
            question: q.question,
            askedAt: q.asked_at,
            answer: q.answer,
            answeredAt: q.answered_at,
          })),
        })),
        cameFrom: customer.cameFrom,
      }
    }
  )
}

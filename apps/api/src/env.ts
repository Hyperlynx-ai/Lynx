import { withRelatedProject } from "@vercel/related-projects"
import { z } from "zod"

/** Every environment variable the API reads, validated once at startup. */
const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /** Local port. Not called PORT: tools and hosts often set PORT for the web app. */
  API_PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  /** Base URL of services/ai. */
  AI_SERVICE_URL: z.url(),
  /** Shared secret sent to services/ai (policy SEC-05). */
  AI_SERVICE_TOKEN: z.string().min(1).optional(),
  /** Supabase project URL (login token verification, admin operations). */
  SUPABASE_URL: z.url().optional(),
  /** Supabase secret key: server-only, bypasses row-level security (SEC-04). */
  SUPABASE_SECRET_KEY: z.string().min(1).optional(),
  /** Supabase publishable key: for queries made as the signed-in user (row-level security applies). */
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
  /**
   * Optional: lets "Run now" start the jobs ingestion workflow at once. A
   * fine-grained GitHub token for this repository only, "Actions: read and
   * write". Without it, requests wait for the hourly run.
   */
  GITHUB_DISPATCH_TOKEN: z.string().min(1).optional(),
  /**
   * LiveKit Cloud project for interviews (Phase 5, project "lynx"). Without
   * them, starting an interview answers 503.
   */
  LIVEKIT_URL: z.url().optional(),
  LIVEKIT_API_KEY: z.string().min(1).optional(),
  LIVEKIT_API_SECRET: z.string().min(1).optional(),
  /**
   * Optional: the address the interview agent reports back to. By default the
   * API's own Vercel address (production or this preview), or localhost.
   */
  INTERVIEW_CALLBACK_URL: z.url().optional(),
  /**
   * Optional: Vercel Cron sends it to the daily job (deleting interview
   * recordings after 30 days, 5.5), GitHub Actions to the hourly email job
   * (8.1). Without it the jobs answer 503.
   */
  CRON_SECRET: z.string().min(16).optional(),
  /**
   * Emails (Phase 8, ADR 0016). Nothing is sent until RESEND_API_KEY and
   * EMAIL_LINK_SECRET are set; everything else works without them.
   */
  RESEND_API_KEY: z.string().min(1).optional(),
  /**
   * The senders, on the domain verified at Resend: account and event emails,
   * and job alerts and the newsletter (see `emailSender`).
   */
  EMAIL_FROM_SUPPORT: z.string().min(3).default("Hyperlynx <support@hyperlynx.ai>"),
  EMAIL_FROM_UPDATES: z.string().min(3).default("Hyperlynx <updates@hyperlynx.ai>"),
  /**
   * Signs the turn-off links in emails and customers' personal links (9.2).
   * Changing it breaks the links already sent.
   */
  EMAIL_LINK_SECRET: z.string().min(32).optional(),
  /**
   * The addresses that may get emails, comma-separated; nobody else does.
   * `*`: everyone with a confirmed address, for production once sign-ups
   * confirm theirs (KL-29).
   */
  EMAIL_ONLY_TO: z.string().optional(),
  /** Emails a day, below Resend's limit (free plan: 100, login emails included). */
  EMAIL_DAILY_LIMIT: z.coerce.number().int().min(0).default(90),
  /** The footer's postal address; job alerts and the newsletter need it. */
  EMAIL_POSTAL_ADDRESS: z.string().min(1).optional(),
  /**
   * Optional: the JSON key file of the service account that reads partners'
   * Google Sheets (9.2). Without it, only sheets that open for
   * anyone with the link can be read.
   */
  GOOGLE_SHEETS_KEY: z.string().min(1).optional(),
  /** Optional: the website's address, for links in emails (default: by environment). */
  WEB_URL: z.url().optional(),
  /** Set automatically by Vercel (this deployment, and the production domain). */
  VERCEL_URL: z.string().optional(),
  VERCEL_PROJECT_PRODUCTION_URL: z.string().optional(),
  /** Set automatically by Vercel. */
  VERCEL_GIT_COMMIT_SHA: z.string().optional(),
  VERCEL_GIT_REPO_OWNER: z.string().optional(),
  VERCEL_GIT_REPO_SLUG: z.string().optional(),
  VERCEL_ENV: z.enum(["development", "preview", "production"]).optional(),
})

export type Env = z.infer<typeof EnvSchema>

export function readEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return EnvSchema.parse({
    ...source,
    // On Vercel, `relatedProjects` in vercel.json links this API to the lynx-ai
    // project (production -> production, PR preview -> same-branch preview).
    // An explicit AI_SERVICE_URL always wins; locally the default is used.
    AI_SERVICE_URL:
      source.AI_SERVICE_URL ??
      withRelatedProject({ projectName: "lynx-ai", defaultHost: "http://127.0.0.1:4500" }),
  })
}

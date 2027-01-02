# Handoff: where the work stands (2027-01-03)

Read this first if you are an agent (or a teammate) picking up the work. It
summarises the state of the project, what comes next, how we work, and the
traps we already fell into. Everything else lives in the repository:
`AGENTS.md` (rules for every agent), `docs/roadmap.md` (all phases and
chunks), `docs/known-limitations.md` (KL-01…KL-110), `docs/decisions/`
(ADRs 0001–0017), `docs/policies/`, `infra/README.md` (accounts, projects,
environment variables, workflows, Vercel quirks).

## 1. The product

**Hyperlynx** is a job platform with an AI agent called **Lynx**. Candidates
(mainly from India) look for jobs, internships and scholarships in the UAE,
Europe and 25+ other countries; recruiters find verified candidates. It
replaces the old "Hyperlynx Academy" site.

The owner's 12 requirements (all must be built before the demo; no deadline):

1. Sign-up / login with email and Google. *(done)*
2. Separate candidate and recruiter logins and flows. *(done)*
3. AI-ranked opportunity cards for candidates. *(done, Phase 3)*
4. A CV section: AI edits and format conversion (PDF / DOCX). *(done)*
5. Recruiter onboarding. *(done, Phase 4)*
6. AI-ranked candidate search for recruiters. *(done, Phase 6)*
7. External jobs (every free source, scraping included) plus affiliated
   jobs, shown with an "Affiliated" tag. *(done, Phases 3-4)*
8. AI interviews (a main selling point): LiveKit, video; recruiters see
   results (and recordings if the candidate opts in); retake every 30 days;
   proctoring in v1. *(built, Phase 5; the live test waits for the Gemini
   key)*
9. Job-specific interviews. *(built, 5.7; same live test)*
10. Email job alerts every 2 days. *(Phase 8)*
11. A fully automatic, personalised weekly newsletter (Resend). *(Phase 8)*
12. A profile page showing what Lynx knows about the candidate. *(done)*

Other owner decisions: three services (Next.js web, Fastify API, Python AI
service); Supabase; a model-agnostic AI layer; recruiters see full candidate
profiles; Vercel hosting; GitHub Actions for scheduled work instead of
Inngest (ADR 0011).

## 2. How we work (owner's working agreement)

- **Build only what was asked.** Be proactive with questions, and always
  give a recommendation with them (the owner usually picks the recommended
  option; make it the first one). Before a phase, ask its open questions.
- **One feature branch per roadmap chunk** (`feat/p<phase>-<name>`), small
  logical commits, one PR to `main` per chunk. **Never push to `main`** (a
  git hook blocks it). Commit as `Sujaanb`. The owner merges PRs. When
  chunks depend on each other, stack the branches and say "merge #N first"
  in the PR. **Before pushing to a PR branch, check it isn't merged yet**
  (`gh pr list --state all`); pushing to a merged branch caused a broken PR
  once.
- **A new chat per phase.** The owner starts each phase in a fresh agent
  chat and pastes a short prompt that points here. Keep this file, the
  roadmap and the ADRs current at the end of every phase, so a new chat
  needs nothing else.
- PRs touching protected areas (`supabase/migrations`,
  `services/ai/config/models.yaml`, auth, `.github/workflows`) need the
  owner's review: list them under "Protected areas" in the PR.
- PR descriptions: what changed for users, how it works, protected areas,
  what the owner must do after merging (exact commands), known limitations
  added, what was checked. End with the Claude Code line. Commits end with
  a `Co-Authored-By:` line for the agent.
- **Log every limitation** you can't resolve now in
  `docs/known-limitations.md` (next free number: **KL-111**) in the same PR.
- Update `docs/roadmap.md` chunk status (In review / Done) in each PR.
- **Never edit a migration that was applied** (even locally merged ones):
  add a new one. `node scripts/check-migrations.mjs origin/main` checks it.
- Speed and demo first; reuse open source (check licences, note in
  `docs/third-party.md`); keep the structure simple.
- **Agent-agnostic:** skills and configs live in `.agents/`; run
  `node scripts/agents-sync.mjs` after editing them (CI checks the mirrors).
  Edit skills only in `.agents/skills/`, never in `.claude/skills/`.

## 3. Design: the `void-terminal-glass` skill, v2

Every UI change follows `.agents/skills/void-terminal-glass/SKILL.md` and its
references (`components.md`, `copy.md`, `motion.md`). Read it before writing
UI. v2 (2026-11-29, PR "design system v2") was rebuilt after studying
taste-skill, impeccable and Emil Kowalski's skills; the owner approved:

- **Headline + lede:** a one-colour white headline, then a separate 20px
  grey paragraph (`Headline` with `title` and `lede`). The old same-size
  two-tone "fused headline" is retired. No trailing full stops in titles.
- **Surfaces:** marketing (expressive), app (precise, no eyebrows, no
  texture), reading (Academy, help), email (Phase 8, light table layout).
- **Type scale:** 68 / 48 / 32 / 20 (`text-lede`, `text-heading`) / 16 /
  14 (`text-small`) / 13 mono. Monospace only for data (numbers, dates, IDs,
  code), never for sentences or "$" prompts.
- **Cards** (`Card`: `bg-surface`, hairline, 0 radius) for things you act
  on; **Badges** (`Badge`: square tints, tones accent / neutral / warning /
  error) for status; `Button` `ghostIcon` for icon actions; icons from
  `lucide-react`.
- Colours unchanged (black, mint `#34D59A` as a signal, red errors only,
  amber attention) plus tints and `border-strong`. Zero radius except pills.
- Motion: purposeful only; `ease-out` `cubic-bezier(0.23, 1, 0.32, 1)`;
  buttons press to 0.97; linked cards lift 2px; reduced motion respected.
- Copy: plain, verb + object buttons, banned clichés ("where X meets Y",
  unlock, seamless…).
- **`pnpm design:lint`** (also inside `pnpm lint` for the web app) fails on
  raw hex colours, Tailwind's default palette, off-system radii and
  shadows, gradients, arbitrary font sizes, bold weights and all-caps.
- The three outside skills were studied and then removed; only
  `void-terminal-glass` remains.

## 4. Accounts and environments

- **GitHub:** org `Hyperlynx-ai`, repo `Lynx` (public, ADR 0009). Owner's
  account: `Sujaanb`. `gh` is logged in. Setting GitHub secrets from an
  agent is blocked: give the owner `gh secret set NAME --repo
  Hyperlynx-ai/Lynx` commands instead. Repository secrets set today:
  `CURATED_SHEET_ID`, `GOOGLE_API_KEY`, `GOOGLE_OAUTH_CLIENT_ID`,
  `GOOGLE_OAUTH_CLIENT_SECRET`, `NVIDIA_API_KEY` (unused since 9.1), `REED_API_KEY`,
  `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROD_DB_PASSWORD`,
  `SUPABASE_STAGING_DB_PASSWORD`.
- **Vercel** (scope `sujaan-bhattacharyyas-projects`, Hobby plan, region
  `bom1`): projects `lynx-web`, `lynx-api`, `lynx-ai`.
  Production: https://lynx-web-pi.vercel.app, https://lynx-api-silk.vercel.app,
  https://lynx-ai-two.vercel.app. Every PR gets previews (they use the
  staging database, KL-08). **Do not touch the `hyperlynx-frontend` project
  or the hyperlynx.ai domain.** Optional and not confirmed: the
  `GITHUB_DISPATCH_TOKEN` in `lynx-api` that makes "Run now" and new
  matches start at once (else hourly; `infra/README.md`).
- **Supabase** (Mumbai): `lynx-staging` = `kwzwcoawnapdyddaiajk`,
  `lynx-prod` = `xwtgskwnoasqxcrqrkdt`. Migrations reach both through the
  `db-migrate.yml` workflow when a PR merges to `main`. Local stack in
  Docker (`pnpm db:start`). Free plan: 500 MB database (KL-06); jobs with
  embeddings take about 140 MB.
- **AI:** everything on the owner's **paid Google key** since 9.1
  (`GOOGLE_API_KEY`; where it is set: `infra/README.md`, AI provider). Gemini
  3.8 Flash writes, Flash-Lite sorts jobs and candidates, `gemini-embedding-2`
  makes the embeddings (768 dimensions). All of it is chosen in
  `services/ai/config/models.yaml`, prices too. NVIDIA NIM is no longer used
  (free: synthetic data only).
- Secrets: real values only in git-ignored `.env.local` files and in
  Vercel / Supabase / GitHub settings. Never print or commit them.
- The owner runs an Anaconda `python -m http.server` on port 8000 — never
  kill it; that's why the AI service runs on **port 4500** locally.

## 5. Architecture (short)

- `apps/web` — Next.js 16 (App Router, `proxy.ts`), Tailwind v4 with the
  design tokens (`packages/ui/src/styles/theme.css`), `packages/ui`
  components. Browser talks only to the web app; `/api/*` is rewritten to
  `apps/api`. Server actions call the API with the user's token
  (`apiFetchAsUser`). Areas: public (`/`, `/recruiters`, auth), candidate
  (`/app`, `/app/opportunities` and a job page with apply,
  `/app/applications`, `/app/notifications`, `/app/profile`, `/app/cv`,
  `/app/settings`), recruiter (`/recruiter`, `/recruiter/onboarding`,
  `/recruiter/jobs` with the job form and each job's `applicants` pipeline,
  `/recruiter/company`, `/recruiter/join`, `/recruiter/notifications`,
  `/recruiter/search`, `/recruiter/candidates/[id]` (the full profile),
  `/recruiter/shortlists`),
  Lynx's chat (`/app/lynx`, `/recruiter/lynx`, and the Ask Lynx panel in
  both areas),
  admin (`/admin` users, `/admin/recruiters`, `/admin/sources`,
  `/admin/companies` = company boards).
- `apps/api` — Fastify 5 + zod; OpenAPI → `packages/types`
  (`pnpm api:types` after route changes). Verifies Supabase JWTs. Candidate
  data is read/written **as the user** (row-level security applies); the
  secret key only for admin work and `ai_calls`. AI calls go through
  `aiClient.call(task, ...)` with per-user daily caps. Modules: health, me,
  admin, candidates, cvs, facts, export, sources (+ companies, dispatch),
  opportunities, recruiters (+ admin queue), postings, applications (+
  notifications), interviews (+ the agent's routes, with a per-interview
  key), search (6.2), candidate-profiles (6.3: profiles, view log,
  shortlists, invitations) and lynx (Phase 7: one chat module for both areas,
  each with its tools). Recruiter, posting and application data is written with
  the secret key after the route checks the caller's company (ADR 0012);
  RLS lets people read only their own rows.
- `services/ai` — FastAPI + Pydantic AI. Tasks: `ping`, `cv_parse`,
  `facts_extract`, `cv_edit`, `job_rerank`, `job_draft`,
  `candidate_rerank`, `candidate_query`, `interview_plan`,
  `interview_score`, `intake_read`, `core_cv`, `core_linkedin`, `core_roadmap`,
  `fact_check`, `lynx_chat` (both chats, streamed) (models in
  `config/models.yaml`, prompts in `prompts/`, evals in `evals/`).
  The **jobs engine** (`lynx_ai/jobs/`, ADR 0011) runs as a CLI in GitHub
  Actions, not on Vercel: `python -m lynx_ai.jobs run|embed|match|check`.
- `services/interview-agent` — Python LiveKit Agents worker
  (`lynx-interviewer`): Gemini Live with the candidate's camera, prompts in
  `prompts/`, reports to `apps/api` with the interview's key. Deployed to
  LiveKit Cloud (project `lynx`) by `interview-agent-deploy.yml` (ADR 0013).
- **Jobs engine** (Phase 3): sources = the curated Google Sheet; free APIs
  (Arbeitnow, RemoteOK, Himalayas, Jobicy, Reed); company boards on
  Greenhouse, Lever, Ashby, SmartRecruiters and Recruitee (63 companies,
  Admin → Companies); scrapers via JobSpy (LinkedIn, Indeed, Glassdoor,
  Naukri; **off by default**, KL-27). Normalisation (country, city, remote,
  type, seniority, field), de-duplication, expiry (deadline passed or not
  seen for 7 days). Matching: embeddings + field / skills / seniority score
  + AI re-rank of the top 30 with a reason → top 100 in `job_matches`.
  `.github/workflows/jobs-ingest.yml`: daily 01:30 UTC (all sources, then
  embed, then match everyone, then index every visible candidate for
  search), hourly (requested sources and candidates), manual dispatch.
- **Candidate search index** (6.1, ADR 0014): `candidate_search`, one row
  per visible, onboarded candidate, kept in step by triggers (opt-out and
  deleting the indexed CV act at once); `services/ai/lynx_ai/search` builds
  the document from the profile and the matching CV (no name, contact or
  chat facts) and embeds it (`python -m lynx_ai.search index`).
- `packages/shared` — zod schemas and labels shared by web and API: `cv.ts`,
  `candidate.ts`, `facts.ts`, `cv-edit.ts`, `jobs.ts` (fields of work, job
  types, feed views, match labels), `policy.ts`.
- Database tables: `profiles`, `ai_calls`, `cvs`, `cv_versions`,
  `candidates`, `consents`, `lynx_facts`, `job_sources`, `job_runs`,
  `jobs` (with `embedding`), `ats_companies`, `candidate_match_state`,
  `job_matches`, `job_saves`, `candidate_search`, `candidate_searches`,
  `candidate_profile_views`, `shortlists`, `shortlist_candidates`,
  `candidate_invites` (plus the Phase 4-5 tables: companies, postings,
  applications, notifications, interviews, and Phase 7's `lynx_chats` and
  `lynx_messages`); function
  `opportunity_feed(...)` (security invoker). pgTAP tests in `supabase/tests/database`.

## 6. Status

- **Phases 0–3: done** and merged (Phase 3 PRs #74–#81; the owner tested
  the feed on production).
- **Design system v2:** merged (#82): skill v2, cards for opportunities,
  headline + lede everywhere, new hero copy, design lint.
- **Phase 4: done** (#83, #84, #85, and #89 for Google recruiter sign-up).
- **Phase 5: built; the live test waits for the Gemini key.** The owner answered the Phase 5 questions on
  2026-12-03: [ADR 0013](decisions/0013-ai-interviews.md). Gemini Live is
  built but **not tested** until the owner has a suitable key (KL-36): test
  only what doesn't need a live interview. 5.1 (agent, interviews table, API,
  deploy workflow) is done: the agent runs on LiveKit Cloud in ap-south and
  deploys from `main` (#92, #96). 5.2 (interviews page, consent, camera and
  microphone check, the room, end screen, transcript page) is done (#97).
  5.3 (question plans from the CV and profile, adaptive difficulty, the
  realtime and pipeline modes) is done (#98). 5.4 (the scorecard: five
  skills per track scored 1-5 with quotes, overall /100, coaching, the
  "Lynx Verified" badge at 70+ for 12 months, and the badge and scores in
  the recruiter's applicant panel) is done (#99); scoring runs when the
  candidate opens the ended interview (KL-43). 5.5 (verification interviews
  recorded in the browser at 480p, uploaded after the room, played through
  signed links, shared with recruiters only if the candidate chooses, deleted
  after 30 days by a Vercel Cron job) is done (#100; `CRON_SECRET` is set
  in `lynx-api`, KL-46 to KL-48). 5.6 (proctoring of verification
  interviews in the browser with MediaPipe: faces, looking away, a phone, a
  covered or switched-off camera, the tab, other windows and full screen;
  flagged moments with small pictures; the integrity summary; the badge held
  while flags need review; the admin review queue at `/admin/interviews`;
  recruiters see the summary only) is done (#101, KL-50 to KL-54). 5.7 (job
  interviews: planned from the job description and the CV, practice for
  any job, and for affiliated jobs that ask for it the interview before
  applying, one try, recorded and proctored, its scores and integrity
  summary sent with the application) is done (#102, KL-55 to KL-59). 5.8
  (a video avatar) is left out for now (owner, ADR 0013). What remains of
  the phase is its "done when": a real interview on production, once the
  owner has a Gemini key that runs Gemini Live.
  The room and both modes are untested until the Gemini key arrives (KL-36,
  KL-42); don't spend LiveKit Inference credits on tests.
- **Phase 6: done** (#103, #104, #106; checked on production 2026-12-11).
  Decisions: [ADR 0014](decisions/0014-candidate-search.md) (opted-in
  candidates with a CV; first name and initial in results; 50 full
  profiles per recruiter in a rolling 24 hours; "Invite to apply"; and the
  calls taken while building 6.3). 6.1 the search index (KL-60 to KL-62),
  6.2 search with Lynx's re-rank at `/recruiter/search` (KL-63 to KL-66),
  6.3 the full profile, the view log, shared shortlists and invitations
  (KL-67 to KL-69). The minimum interview score filter is in the API but
  not yet on the search page.
- **Phase 7: done** (#108 to #112). Decisions:
  [ADR 0015](decisions/0015-lynx-assistant.md). Lynx's chat for candidates
  (7.1 the chat, 7.2 seven tools with cards and Undo, 7.3 the grounding and
  tone evals) and for recruiters (7.4: jobs, applicants, candidate search,
  drafting and rewriting jobs). #111 fixed the feed's search, which looked
  for a role as one exact phrase. Limitations KL-71 to KL-88. A signed-in
  chat on production hasn't been tried by an agent: that is the owner's
  check.
- **Phase 8, emails: built and merged** (#115, #122, #123, #124); login emails
  wait in #125. Sending to everyone waits for the email domain. See "Phase 8"
  below.
- **Phase 9, the Academy: new plan** (2027-01-02), being built: the Core
  Program, run on the website from the form to the results. Read
  [ADR 0017](decisions/0017-core-program.md) first, then the chunks in the
  roadmap. 9.1 (the paid Google key) and 9.2 (customers, partner lists,
  personal links) are merged. 9.2 in short: `apps/api/src/modules/customers`
  (`rows.ts` cleans a partner's rows, `sheets.ts` reads Google Sheets,
  `links.ts` signs personal links), `public.customer_rows_import()` decides who
  is new, `/admin/customers` shows it, `/join/<token>` opens a place and
  `/go/<slug>` is a channel's short link. Real customers are private: never in
  the repository, a log, a prompt or staging.
  9.3 (the intake form) in short: `packages/shared/src/intake.ts` holds the
  form, what is missing and the stages; `apps/api/src/modules/intake` saves it;
  `services/ai/lynx_ai/intake.py` fills it in from the CV and LinkedIn PDF; the
  14-day clock runs in database triggers (`intakes`, `intake_questions`), so
  never write `due_at` or `paused_at` from code. Customers use `/app/program`,
  the team `/admin/customers/<id>`.
  9.4 (the drafts) in short: `services/ai/lynx_ai/results/` writes five documents
  per customer at night (`results.yml`): `facts.py` makes numbered lines of what
  the customer told us (never their name, contact details, nationality, visa or
  pay), a model writes from them, code puts in employers, titles and dates, and
  `check.py` asks a second call which lines are behind each sentence. What is
  still open after three tries is marked for the team. `public.draft_states()`
  decides what is due; `packages/shared/src/results.ts` mirrors `documents.py`.
  The team reads them at `/admin/customers/<id>/results/<item>`; customers see
  nothing. Next is 9.5, the two approvals and the release.
- Phase 4 decisions: [ADR 0012](decisions/0012-recruiters-jobs-applications.md)
  (the owner tested the flow on production).
- **Phase 4 — recruiter onboarding, jobs and applications**
  (`docs/roadmap.md`): 4.1 recruiter onboarding (company, domain check,
  pending state, admin approval queue, invites), 4.2 job posting (AI help
  drafting, draft / published / closed, "Require Lynx interview"; published
  jobs enter the candidate feed as **Affiliated** with in-platform apply),
  4.3 applications (one-click apply with a chosen CV version, candidate
  tracker, recruiter pipeline new / shortlisted / rejected / hired,
  notifications). Done when: on production a recruiter is approved, posts a
  job, a candidate applies, and the recruiter moves the application through
  the pipeline.
- Questions to ask the owner before Phase 4 (with recommendations), at
  least: how a company is created and verified (email domain matches the
  website domain, plus admin approval: recommended); whether one person can
  belong to several companies (no, for now); what a job form needs
  (title, location, type, remote, salary range optional, description with
  AI draft, deadline, "Require Lynx interview"); how affiliated jobs enter
  the feed (a `hyperlynx` source in `jobs` with `is_affiliated`, ranked
  like the rest but marked: recommended); what "notifications" means before
  Phase 8's emails (in-app only for now: recommended); and pipeline view
  (stage columns with a table/list toggle).

### Phase 8: built, waiting for the email domain

The owner's answers and the design are in
[ADR 0016](decisions/0016-emails.md).

**Where it stands (2026-12-31):** the secrets are set in `lynx-api`, but
`hyperlynx.ai` isn't verified at Resend yet, so production uses Resend's test
sender (`EMAIL_FROM_SUPPORT` and `EMAIL_FROM_UPDATES` are
`onboarding@resend.dev`), which only delivers to the address of the Resend
account. `EMAIL_ONLY_TO` holds that one address. Once the domain is verified:
remove the two sender settings (the code's defaults are right), redeploy
`lynx-api`, set the repository secret `RESEND_API_KEY`, merge #125, sign up once
to test it, then set `EMAIL_ONLY_TO` to `*`.

**8.1, email infrastructure: done** (#115). Senders since 2026-12-27:
`support@hyperlynx.ai` and `updates@hyperlynx.ai` (`emailSender`).

- **Database:** `20261212180000_emails.sql`: `emails` (queue and log, filled
  by a trigger on `notifications`), `email_preferences`, the functions that
  claim, start and queue the daily summaries.
- **Templates:** `packages/emails`, compiled on install; `renderEmail(kind,
  data, context)`. Kinds, switches and reasons: `packages/shared/src/emails.ts`.
- **API:** `apps/api/src/modules/emails/`. Routes with
  `config: { sendsEmail: true }` send after answering (`lib/background.ts`);
  `.github/workflows/emails.yml` calls `POST /cron/emails` every few hours.
- **Web:** switches in Settings ("Your emails"), `/unsubscribe` and
  `/email-preferences` (signed links, no sign-in), `/admin/emails`
  (previews, test, log), `/auth/confirm` (one button, for login emails).
- **Nothing is sent** until the owner has done `infra/README.md`, "Emails".
  To try sending without Resend, start the API with a `fetch` that answers for
  `api.resend.com`, and list made-up addresses in `EMAIL_ONLY_TO`.

**After the owner's setup, a small PR:** in `supabase/config.toml`, SMTP
(`[auth.email.smtp]`, password `env(RESEND_API_KEY)`), the two templates
(`[auth.email.template.confirmation]` "Confirm your email",
`[auth.email.template.recovery]` "Choose a new password"), a higher
`email_sent`, and `enable_confirmations = true` under the two remotes only (the
browser tests sign up without confirming); and that secret in
`db-migrate.yml`. Both templates were tested locally with Mailpit.
Then `EMAIL_ONLY_TO=*` in production opens emails to everyone (KL-29).

**8.2, job alerts: done** (#123).
`emails_queue_job_alerts(day)` picks up to 5 jobs per candidate
(`jobs_to_email`), `emailed_jobs` remembers what was really sent, and Vercel's
daily cron (04:00 UTC, `apps/api/vercel.json`) starts the morning's emails.
They need `EMAIL_POSTAL_ADDRESS`.

**8.3, the newsletter: done** (#124).
`services/ai/lynx_ai/newsletter.py` writes the issues overnight
(`.github/workflows/newsletter.yml`; prompt `newsletter.md`, eval
`evals.newsletter`) and queues them with `newsletter_add`; the API adds the
team's note when it sends. Locally: `uv run python -m lynx_ai.newsletter
--issue <a Tuesday> --tests` writes for the made-up accounts too.

**What already exists to build on:**

- Consent: candidates choose "job alerts" and "newsletter" at onboarding and
  in Settings (both off until ticked; `candidates.job_alerts`,
  `candidates.newsletter`, each change logged in `consents`).
- New matches: `job_matches` (ranked, with Lynx's reasons) and
  `opportunity_feed(...)`; the jobs engine matches everyone daily after the
  01:30 UTC run (`.github/workflows/jobs-ingest.yml`).
- In-app notifications: the `notifications` table and the API's
  `notifications` module say which events exist.
- AI writing: add a task for the newsletter (`models.yaml` is protected),
  with its prompt, cap and eval. NVIDIA's and Gemini's free tiers are small
  (KL-20, KL-73), so a newsletter for everyone has to be spread out.
- Design: the skill's "Email (Phase 8)" section and the Email surface rules.
- Real inboxes: only synthetic accounts exist, so test emails must go to the
  owner's address or Resend's test addresses, never to made-up ones.

## 7. Evals (policy AI-04)

Every AI task has an eval in `services/ai/evals/` (synthetic data); results
are committed in `evals/results/`. On Gemini (2027-01-02): cv_parse 1.0,
facts_extract 0.979, cv_edit 1.0, job_rerank 1.0, candidate_rerank 1.0,
embeddings 0.965, job_draft 1.0 (drafting and, from 7.4, rewriting),
lynx_chat 1.0, lynx_grounding 0.957, lynx_tone 0.989, lynx_recruiter 0.989,
newsletter 1.0, intake_read 1.0, fact_check 1.0 (39 planted mistakes, 39 true
sentences), core_results (whole drafts, read again by another model; about 6
minutes and $2.50 a run), interview_plan 1.0, interview_score 1.0 (15-20 s a
scorecard). Run one after any prompt or model change
and commit the result; on the paid key, four at a time is fine. A new AI
task (for example Phase 4's job-description drafting) needs its prompt file,
a `models.yaml` entry (protected area) and an eval.

## 8. Commands

| What | Command |
|---|---|
| Install | `pnpm install` (Python: `uv sync` in `services/ai`; scrapers: `uv sync --group scrapers`) |
| Run everything (web 3000, api 4000, ai 4500) | `pnpm dev` |
| Local database | `pnpm db:start`, then `pnpm db:env` (writes `.env.local` keys) |
| Apply new migrations locally | `pnpm supabase migration up --local` |
| Database tests | `pnpm db:test` |
| All JS checks | `pnpm check` (or `pnpm turbo run lint typecheck test build`) |
| Design lint | `pnpm design:lint` |
| AI service checks | in `services/ai`: `uv run ruff check . && uv run ruff format --check . && uv run pyright && uv run pytest -q` |
| Browser tests | `pnpm e2e` (or `pnpm --filter web exec playwright test`) |
| AI evals (real model, uses quota) | in `services/ai`: `uv run python -m evals.<task>` |
| Jobs locally | in `services/ai`: `uv run python -m lynx_ai.jobs run --source greenhouse`, `... embed`, `... match --all` |
| A Core customer's drafts locally | in `services/ai`, with `DATABASE_URL` of the local database: `uv run python -m lynx_ai.results --customer <enrolment id>` |
| After API route changes | `pnpm api:types` |
| After editing a shared file the API uses | `pnpm shared:sync` |
| After editing `.agents/` | `node scripts/agents-sync.mjs` |
| Migration rules | `node scripts/check-migrations.mjs origin/main` |
| Make someone admin | `pnpm admin:set-role <email> admin [--env staging\|production --yes]` |

Accounts: on 2026-11-30 the owner had **every account deleted** in
production, staging and the local database (to test the recruiter flow from
scratch); jobs from the sources were kept. The e2e tests create their own
synthetic accounts (`testEmail()` in `apps/web/e2e/helpers.ts`, password
`PASSWORD` there). An admin is any account made admin with
`pnpm admin:set-role` (one role per account, so use a separate account for
admin). Local data: about 12,000 company-board jobs with embeddings.

## 9. Traps we already hit (read these)

- **KL-19: the deployed API can't import workspace TypeScript packages.**
  Never import `@lynx/shared` in `apps/api`. Add the file to `FILES` in
  `scripts/shared-sync.mjs`, run `pnpm shared:sync`, import from
  `apps/api/src/shared/`. CI checks the copies.
- **Evals spend the live site's credit:** the Google key is prepaid and the same
  one everywhere. Tuning 9.4 used it up (2027-01-03), and then no AI feature
  answers on the live site (error 402). Try one or two people first
  (`evals.core_results nurse --only cv-1`), add up the cost, and ask the owner
  before a full run.
- **Number checks compare text:** "5.5" once counted as "55" because the check
  dropped the point. `numbers()` in `lynx_ai/intake.py` is used by the form and
  the drafts; test both after a change.
- **Our questions aren't facts:** "Have you used NetSuite? No" contains NetSuite.
  Code that looks for a word in a customer's answers must skip those lines.
- **KL-15: Vercel compiles the API with strict mode off.** `pnpm typecheck`
  runs an extra non-strict check.
- **Never edit an applied migration** (PR #77 broke CI that way): add a new
  migration. New migrations are applied by `db-migrate.yml` on merge.
- **The local dev servers:** `uvicorn --reload` on Windows kills Turborepo;
  `services/ai/dev.py` replaces it. If a Next.js page or layout doesn't
  pick up an edit, restart the dev server (it happened with a layout).
- **An address changed in the browser breaks `router.refresh()`:** Lynx's page
  sets `?chat=` with `history.replaceState`; a refresh then starts the page
  again from the top. Refresh only the page behind the panel.
- **GLM and tool arguments:** an optional argument gets left out, a nullable
  one sometimes garbled; check arguments on the API's side and tell the model
  everything that is wrong at once (KL-88).
- **Canned tool results hide real faults.** Evals passed while the real search
  found nothing (#111) and a rewrite added requirements (7.4): after a change
  to Lynx, also try it in the app.
- **Docker Desktop** may not be running after a restart: start
  `%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe`, wait, then
  `pnpm db:start` (run it again if the first try says the database is not
  ready).
- **Windows shell:** long heredocs with quotes can be cut off or refused; write
  scripts or files with the editor tool, then run them. Regex escapes in
  Python strings passed through bash get mangled (`\b`): put the script in
  a file. `rm -rf "$VAR/…"` is refused by a safety check: use
  `"${VAR:?}/…"`.
- **AI free tiers:** keep AI calls sequential (the newsletter writes three at
  once), keep the fallback chain, set `timeout_s` per task. NIM embeddings occasionally return 422 for a batch:
  `embed.py` retries, then embeds job by job.
- **GitHub schedules** start late on a new workflow and can be delayed;
  "Run now" without `GITHUB_DISPATCH_TOKEN` waits for the hourly run.
- **Public workflow logs:** the jobs CLI prints counts only. Never log
  candidate data or keys there.
- **e2e without AI:** seed with `seedParsedCv()` and `seedMatchedJob()`
  (apps/web/e2e/helpers.ts); CI has no AI service and an empty jobs table.
- Vercel: the API entry must stay `apps/api/src/server.ts`; new build-time
  env vars go into `turbo.json`.
- New API env vars: add to `apps/api/src/env.ts`, `.env.example`,
  `scripts/local-env.mjs` (if local), Vercel (production = prod project,
  preview = staging), and `infra/README.md`.
- Next.js prints a hidden `role="alert"` route announcer: in Playwright,
  match alerts by text (`expectAlert`).
- New candidates are redirected from `/app` to `/app/onboarding` until
  onboarding is complete; e2e tests use `onboardedCandidate()`.
- Pages with an AI call take 15–60 s; show a `LoadingState`.
- **Long calls are not server actions:** Next.js runs a page's server
  actions one at a time, so a minute-long action (Lynx's re-rank) made
  every other action on the page wait. Call long work through a route
  handler with `fetch` (`/recruiter/search/rerank`, and the intake form's
  saving under `/app/program/form/[part]`). A server action that revalidates
  also reloads the page somebody is typing in.
- **Profile links are never prefetched** (`prefetch={false}`): opening a
  candidate's profile is logged and counted.
- **After a migration, run `pnpm db:pull`** (policy DB-07) and commit the
  Drizzle schema; it was skipped from Phase 0 until 6.3, and
  `packages/db/scripts/postpull.mjs` now fixes what drizzle-kit can't print
  (empty-string defaults, `halfvec` columns).
- **A column that points at another table needs its own index** if rows of
  that table are ever deleted: Postgres doesn't make one, and each deletion
  then reads the whole table. The daily jobs run failed that way on
  2027-01-02 (`jobs.duplicate_of`); `jobs.test.sql` now checks it for jobs.
- **Dependabot's pull requests get no repository secrets**, so "Check
  (staging)" fails on them. "Update branch" from a person's account runs the
  checks again with the secrets.
- On Windows the first visit to a dev route can take 10–15 s to compile:
  warm new pages before running Playwright against `pnpm dev`, or expect
  first-run timeouts.

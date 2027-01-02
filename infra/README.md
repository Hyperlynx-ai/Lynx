# infra/: deployment

How Hyperlynx is deployed. **Protected area**: the owner approves changes.
Decisions: `docs/decisions/0005-hosting.md`.

## Accounts

| Service | Account | Notes |
|---|---|---|
| GitHub | org `Hyperlynx-ai` (owners: `Sujaanb`, `sujaan-web`) | Commit and merge as `Sujaanb`. |
| Vercel | owner's personal Hobby account (scope `sujaan-bhattacharyyas-projects`), GitHub login connection `Sujaanb` | On Hobby, only commits authored by `Sujaanb` deploy. |
| Supabase | owner's personal org (`Sujaanb's Org`), signed in through GitHub `Sujaanb` | |

The same Vercel account also hosts `hyperlynx-frontend`, which serves
`www.hyperlynx.ai`. Leave it alone; the domain moves to `lynx-web` only when
the owner decides. The domain's DNS is at a third-party provider (not Vercel
DNS), so new DNS records (e.g. for email sending) are added there.

## Vercel

| Project | ID | Root directory | Framework | Region |
|---|---|---|---|---|
| `lynx-web` | `prj_yDAXoM3O52htt2A4fkoqMAtXdbJL` | `apps/web` | Next.js | `bom1` (Mumbai) |
| `lynx-api` | `prj_sFEYZ2JalCln3t8KZjQkrqcUKPpk` | `apps/api` | Fastify | `bom1` |
| `lynx-ai` | `prj_WhRCtUV7g4eR0RDkBAoApNeBgI2f` | `services/ai` | FastAPI | `bom1` |

- Each app has a `vercel.json` (region, and `relatedProjects` so `lynx-web`
  finds the matching `lynx-api` deployment, and `lynx-api` finds `lynx-ai`:
  production → production, PR preview → same-branch preview).
- `main` deploys to production; every PR gets preview deployments.
- Node.js 22 for `lynx-web` and `lynx-api`; Python 3.12 (`.python-version`) for
  `lynx-ai`.

### Environment variables

| Project | Variable | Environments | Notes |
|---|---|---|---|
| `lynx-web`, `lynx-api` | `ENABLE_EXPERIMENTAL_COREPACK=1` | all | lets Vercel use pnpm 12 from `packageManager` |
| `lynx-api`, `lynx-ai` | `AI_SERVICE_TOKEN` | production, preview (different values) | shared secret for API → AI calls |
| `lynx-ai` | `GOOGLE_API_KEY` | production, preview | the paid Google key, for every AI task (see AI provider below) |
| `lynx-api` | `SUPABASE_URL` | production (lynx-prod), preview (lynx-staging) | Supabase project URL |
| `lynx-api` | `SUPABASE_SECRET_KEY` | production, preview (per project) | server-only; bypasses row-level security |
| `lynx-api` | `SUPABASE_PUBLISHABLE_KEY` | production, preview (per project) | for queries made as the signed-in user (CVs and other candidate data) |
| `lynx-api` | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | production, preview (same LiveKit project) | interviews (Phase 5): dispatching the agent and candidate tokens; without them starting an interview answers 503 |
| `lynx-api` | `CRON_SECRET` | production | at least 16 random characters; Vercel sends it to the daily Cron job (`apps/api/vercel.json`, `GET /cron/recordings`) that deletes interview recordings after 30 days (5.5). Without it the job answers 503 and nothing is deleted. Vercel runs Cron jobs on production only. The same goes for `GET /cron/emails` every morning (8.2). GitHub sends the same value to `POST /cron/emails` as the retry (8.1), so it is also a repository secret |
| `lynx-api` | `RESEND_API_KEY` | production (and preview, to test there) | sends emails (8.1); without it nothing is sent |
| `lynx-api` | `EMAIL_LINK_SECRET` | production, preview (different values) | at least 32 random characters; signs the turn-off links in emails and customers' personal links (9.2). Changing it breaks the links already sent |
| `lynx-api` | `GOOGLE_SHEETS_KEY` | production only | the JSON key file of the service account that reads partners' Google Sheets (see Customer lists below); without it customers come from uploaded files |
| `lynx-api` | `EMAIL_ONLY_TO` | production, preview | comma-separated addresses that may get emails; without it nobody does. `*` (production, only once sign-ups confirm their address): everyone with a confirmed one |
| `lynx-api` | `EMAIL_POSTAL_ADDRESS` | production, preview | the footer's postal address; job alerts and the newsletter need it (8.2, 8.3) |

`S=sujaan-bhattacharyyas-projects`, then:
- list: `vercel env ls --scope $S --project <project>`
- add: `vercel env add <NAME> --environment <env> --scope $S --project <project> --sensitive`
  (the value is read from the terminal; never put it in a file in the repo).
  For several environments repeat the flag (`--environment production
  --environment preview`): in PowerShell an unquoted `production,preview`
  reaches Vercel as `production preview` and is refused.

### Deployment Protection (owner setting)

Vercel protects every `*.vercel.app` URL, production included, with a Vercel
login by default. In each project's Settings → Deployment Protection:
- `lynx-web`: Vercel Authentication → "Only Preview Deployments" (the public
  site must be reachable).
- `lynx-api`, `lynx-ai`: Vercel Authentication → disabled. They are called
  server-to-server (web → api → ai) and protect themselves (login tokens,
  service token).

### Jobs ingestion (GitHub Actions, ADR 0011)

`.github/workflows/jobs-ingest.yml` runs `python -m lynx_ai.jobs` in
`services/ai`: daily at 01:30 UTC for every enabled source (production),
for sources an admin asked to "Run now" (started at once by the API when
`GITHUB_DISPATCH_TOKEN` is set in the `lynx-api` Vercel project, else by the
hourly run), and manually from
Actions -> Jobs ingestion -> Run workflow (choose production or staging, and
optionally some sources). It finds each project's connection pooler through
the Supabase Management API (`scripts/ci/supabase-db-url.py`).

Repository secrets it reads (set with `gh secret set NAME --repo
Hyperlynx-ai/Lynx`, which prompts for the value): `SUPABASE_ACCESS_TOKEN`,
`SUPABASE_PROD_DB_PASSWORD`, `SUPABASE_STAGING_DB_PASSWORD` (already set),
`CURATED_SHEET_ID`, `REED_API_KEY` and `GOOGLE_API_KEY` (embeddings and AI
re-ranking). A missing source key only fails that source; without the AI key
the embed, match and index steps are skipped.

`GITHUB_DISPATCH_TOKEN` (Vercel, `lynx-api`, Production and Preview): a
fine-grained personal access token with access to `Hyperlynx-ai/Lynx` only
and the single permission "Actions: read and write". Production dispatches
to the production database, previews to staging. Rotate it before it
expires (GitHub emails a reminder).

Locally: `pnpm db:start`, then in `services/ai`: `uv run python -m
lynx_ai.jobs check` or `run --source <id>` (uses `DATABASE_URL` from
`.env.local`).

### Core customers' results (ADR 0017)

`.github/workflows/results.yml` runs `python -m lynx_ai.results` in `services/ai`
four times a night in India, with the same repository secrets as the jobs
ingestion. It writes what is due (`public.draft_states()`), sends nothing to
anybody and prints counts only. To have a new draft at once, run the workflow by
hand and choose production.

### Emails (Resend, ADR 0016)

`apps/api` sends every email through Resend's API: right after the request
that caused it, every morning when Vercel's cron calls `GET /cron/emails`
(`apps/api/vercel.json`, 04:00 UTC: the day's summaries and job alerts), and
every few hours when `.github/workflows/emails.yml` calls it too (retries).
Supabase Auth sends the login emails itself. `/admin/emails` shows whether
sending is on, what each email looks like, a "Send it to me" button, the note in
the next newsletter and the log.

The weekly newsletter is written before it is sent:
`.github/workflows/newsletter.yml` runs `python -m lynx_ai.newsletter` in
`services/ai` five times between Monday evening and Tuesday morning in India,
with the same repository secrets as the jobs ingestion. To try it, run the
workflow by hand on a Monday or Tuesday (it uses staging unless you choose
production).

Switching it on (owner, once):

1. Create a free account at resend.com with a company address, not a person's
   (while the domain isn't verified, Resend delivers only to that address, and
   only from `onboarding@resend.dev`: to test like that, set
   `EMAIL_FROM_SUPPORT` and `EMAIL_FROM_UPDATES` in `lynx-api` to it, and remove
   both later). Add the domain `hyperlynx.ai`
   (region: Tokyo is the closest to India). If Resend says another account
   has it, choose to claim it.
2. In Cloudflare → `hyperlynx.ai` → DNS, add the records Resend shows for
   sending, each with the proxy off ("DNS only"): they are named `send` and
   `resend._domainkey`. Replace the old `send` TXT record if it differs. Leave
   the Google records (MX, SPF, `google._domainkey`) and `_dmarc` alone, and
   don't switch on Resend's "receiving": it would take over the team's
   mailboxes. Wait until Resend says "Verified".
3. Create an API key with "Sending access" for that domain only.
4. Set the secrets. Each command asks for the value; type it there and
   nowhere else. `CRON_SECRET` must be the same in both places, so make a new
   one (32+ random characters) and replace the old one in Vercel.

   ```powershell
   vercel env add RESEND_API_KEY --environment production --scope sujaan-bhattacharyyas-projects --project lynx-api --sensitive
   ```

   Repeat it for `EMAIL_LINK_SECRET`, `EMAIL_ONLY_TO` (your own address for
   now), `EMAIL_POSTAL_ADDRESS` and `CRON_SECRET` (first remove the old one: the same command with `rm`
   instead of `add`, without `--sensitive`), then:

   ```powershell
   gh secret set CRON_SECRET --repo Hyperlynx-ai/Lynx
   ```

5. Redeploy `lynx-api` (Vercel → Deployments → Redeploy), open
   `/admin/emails` and press "Send it to me". Then Actions → Emails → Run
   workflow: it prints `"configured":true`.
6. Say so: a small PR then gives Supabase the same sender (SMTP
   `smtp.resend.com`, port 465, user `resend`, the API key as the password in
   the repository secret `RESEND_API_KEY`) and our templates
   (`supabase/templates/`), and turns on email confirmation. It is separate
   because `supabase config push` fails without that secret, which would also
   stop production migrations.
7. Once a new sign-up has to confirm its address, set `EMAIL_ONLY_TO` to `*` and
   redeploy: from then on everyone gets their emails.

### Customer lists (Google Sheets, chunk 9.2, ADR 0017)

Partner companies send their customers in a list. `/admin/customers/lists` takes
a Google Sheet, which `.github/workflows/customers.yml` has read by calling
`POST /cron/customers` (set to every hour; GitHub really runs it every few hours,
KL-91), or an Excel or CSV file. Nothing about a customer is ever in a log.

Without further setup the API reads a sheet that opens for **anyone with the
link** (KL-99). Whoever has that link sees every customer's contact details, so
never put it in this repository, an issue or a pull request, and move to the
service account soon.

With a **service account**, a Google identity without a person which can only
read what is shared with it, the sheet stays private:

1. In [Google Cloud](https://console.cloud.google.com/), in the project of the
   Gemini key: "APIs & Services" > "Library" > **Google Sheets API** > "Enable".
2. "IAM & Admin" > "Service accounts" > "Create service account", named
   `lynx-sheets-reader`. Give it **no** roles.
3. Open it > "Keys" > "Add key" > "Create new key" > **JSON**. A file is
   downloaded. If Google says that creating keys is disabled, an organisation
   policy forbids it (`iam.disableServiceAccountKeyCreation`): an organisation
   admin can make an exception for this project.
4. In Vercel, project `lynx-api`: add `GOOGLE_SHEETS_KEY` for **Production**,
   sensitive, with the whole content of the file. Then delete the file, and
   redeploy `lynx-api`. Real customers stay out of staging, so Preview has no key.
5. `/admin/customers/lists` now shows the account's address. The sheet's owner
   shares the sheet with it as a **viewer**; the sheet itself stays private.
   (If the owner's organisation blocks sharing outside it, their admin has to
   allow this address.)
6. Add the partner under "Sources", then the sheet under "Partner lists". A sheet
   that is already there keeps working: once it is shared with the account, set
   its general access back to "Restricted".

A personal link (`/join/…`) is signed with `EMAIL_LINK_SECRET`. Until the website
can email customers, an admin downloads the links and sends them by hand.

### Vercel quirks (keep these or deployments break)

- **`apps/api` entry:** Vercel looks for `src/app.ts`, `src/index.ts` or
  `src/server.ts` (in that order) and needs that file to import `fastify`.
  Our entry is `src/server.ts`; never add a `src/app.ts` or `src/index.ts`.
  On Vercel it exports a request handler; `listen()` runs only locally.
- **Type resolution:** Vercel's TypeScript compile for `apps/api` does not
  follow pnpm symlinks, so `pnpm-workspace.yaml` hoists every package to the
  root `node_modules` (`publicHoistPattern: "*"`).
- **`services/ai` install:** its small `package.json` (for Turborepo) makes
  Vercel run `pnpm install`, which would skip the Python install. So
  `services/ai/vercel.json` sets `installCommand` to
  `uv sync --frozen --no-dev`.
- **Build cache:** `turbo.json` lists `API_URL`, `AI_SERVICE_URL`,
  `VERCEL_ENV`, `VERCEL_RELATED_PROJECTS` and `NEXT_PUBLIC_*` as build
  inputs. The API address is baked into the web build, so without this,
  Turborepo's cache reused an old build pointing at the wrong API.
  Add any new build-time variable there.
- **Cold starts:** the API waits up to 10 s for the AI service's health
  check, because a cold Python function can take several seconds.
- **Plan:** Vercel Hobby cannot connect a private repository owned by a
  GitHub organization. The repository is public for that reason (ADR 0009);
  making it private again requires Vercel Pro first.
- **Related projects** (web → api → ai URLs) only work for Git deployments.
  A manual `vercel deploy` of the API reports `"ai": "unreachable"`; that is
  expected.

### Verify a deployment

```
vercel curl https://<deployment-url>/health --scope sujaan-bhattacharyyas-projects
vercel logs <deployment-url> --scope sujaan-bhattacharyyas-projects
```

## Supabase

See `supabase/AGENTS.md`. Projects: `lynx-staging` (`kwzwcoawnapdyddaiajk`)
and `lynx-prod` (`xwtgskwnoasqxcrqrkdt`), both in Mumbai. Migrations reach
them only through `.github/workflows/db-migrate.yml`.

## Roles and admins

Roles are `candidate`, `recruiter` and `admin`. Nobody can give themselves a
role from the website; the owner changes roles with:

```
pnpm admin:set-role <email> <candidate|recruiter|admin>                          # local
pnpm admin:set-role <email> <candidate|recruiter|admin> --env staging --yes
pnpm admin:set-role <email> <candidate|recruiter|admin> --env production --yes
```

Hosted environments use the owner's Supabase CLI login (`pnpm supabase
login`) to fetch the secret key; it is never printed or saved. The account
must exist first (sign up on the site).

## AI provider (Google, chunk 9.1)

Every AI task and the embeddings use the owner's **paid** Google key
(`GOOGLE_API_KEY`). On a paid key Google doesn't use what we send to improve
its products; on a free one it may (policy AI-02). A key is paid when its
project in Google AI Studio has billing switched on. Set a monthly spending
limit there too.

The key lives in four places: Vercel `lynx-ai` (production and preview, then
redeploy), the repository secret (`gh secret set GOOGLE_API_KEY --repo
Hyperlynx-ai/Lynx`), LiveKit (`lk agent update-secrets`) and
`services/ai/.env.local` on a developer's computer.

**Changing the model or provider:** edit `services/ai/config/models.yaml`, run
`pnpm shared:sync`, run the evals of the tasks that changed, and give the new
provider's key to `lynx-ai` and to the workflows that use it
(`jobs-ingest.yml`, `newsletter.yml`, `results.yml`). Changing the **embedding** model also
needs its scale and a run of the "Jobs ingestion" workflow after the merge; the
steps are in `models.yaml`.

## LiveKit Cloud (interviews, Phase 5, ADR 0013)

- Project `lynx` on the owner's account, free Build plan (KL-34), URL
  `wss://lynx-106hyicn.livekit.cloud`. The CLI is `lk` (`winget install
  LiveKit.LiveKitCLI`), signed in with `lk cloud auth`.
- The interview agent (`services/interview-agent`) runs on LiveKit Cloud in
  region `ap-south` (Mumbai). Created on 2026-12-07 with `lk agent create`,
  which wrote `services/interview-agent/livekit.toml`; deployed by
  `.github/workflows/interview-agent-deploy.yml` on merges to `main` (repository
  secrets `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`). `lk` mistakes
  the folder for a Node.js agent because of its `package.json`, so the
  workflow removes that file before deploying (KL-37).
- The agent's own secret, `GOOGLE_API_KEY`, is set with
  `lk agent update-secrets` (never in git or GitHub).
- `lynx-api` must keep Vercel login protection off so the agent can report
  back (KL-35).

## Coming later

- Inngest (background jobs), Phase 3.

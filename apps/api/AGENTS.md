# apps/api: agent guide

The backend API (Fastify 5, TypeScript strict, zod). It is the only place that
decides who may do what (policy SEC-02). The root `AGENTS.md` still applies.

## Commands (run from the repo root)

| What | Command |
|---|---|
| Run everything | `pnpm dev` (API on http://localhost:4000) |
| Only the API | `pnpm --filter api dev` |
| Tests / lint / types | `pnpm --filter api test` · `lint` · `typecheck` |
| Regenerate the typed client after changing routes | `pnpm api:types` |

## Structure

```
src/
  server.ts          entry point (Vercel runs this file; keep the name)
  create-app.ts      buildApp(): registers plugins and every module.
                     (Not named app.ts: Vercel would treat that as the entry.)
  env.ts             all environment variables, validated with zod
  lib/               Supabase clients: admin (secret key) and per-user
  shared/            GENERATED copies of packages/shared files (pnpm shared:sync)
  modules/<name>/    one folder per feature
    routes.ts        Fastify routes with zod schemas (request + response)
    service.ts       business logic, no HTTP details
    *.test.ts        Vitest tests using app.inject()
```

## Rules

- Every route declares zod schemas for its input and its response; they
  become the OpenAPI spec (`/openapi.json`) and the typed client in
  `packages/types`. Run `pnpm api:types` and commit the result.
- Every route checks the caller's role and ownership (from Phase 1 on).
- Never log personal data or IP addresses; the logger is configured for this.
- Never import `@lynx/shared` (or other workspace TypeScript packages): the
  deployed API can't load them (KL-19). Add the file to `FILES` in
  `scripts/shared-sync.mjs`, run `pnpm shared:sync`, and import from
  `src/shared/`.
- Candidate data is read and written **as the user** (`cvStoreFor`, the
  publishable key + their token) so row-level security applies; the secret
  key is only for what users can't do themselves (ADR 0010).
- AI calls go through `aiClient.call(task, ...)`: it enforces the daily cap
  (`modules/ai/caps.ts`) and logs every call in `ai_calls`.
- Emails (ADR 0016): the database queues one when a notification of an
  emailed kind is added. A route that causes such a notification sets
  `config: { sendsEmail: true }`, and it goes out after the answer. Never call
  Resend elsewhere; templates live in `packages/emails`, kinds and switches in
  `packages/shared/src/emails.ts`.
- Calls to `services/ai` send `Authorization: Bearer ${AI_SERVICE_TOKEN}`.
- New environment variables go in `src/env.ts` and `.env.example`.
- Tests never call real external services (policy TEST-03): stub `fetch`.

## Authentication (protected area)

- Callers send `Authorization: Bearer <Supabase access token>`. Add
  `preHandler: requireUser` to a route; it verifies the token locally
  (ES256 public keys from the project's JWKS) and sets `request.user`.
- `supabaseAdmin` (secret key) bypasses row-level security: check the
  caller's role and ownership before every use.
- External services are injected through `AppDeps` in `create-app.ts`, so
  tests can pass fakes (see `modules/me/me.test.ts`, which signs its own test
  tokens).

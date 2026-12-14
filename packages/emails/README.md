# @lynx/emails

The emails Hyperlynx sends, as React components (ADR 0016).

- `src/templates.tsx`: what each email says, and made-up sample data.
- `src/ui.tsx`: the layout and the few table components they share (design
  skill, "Email"). Inline styles only: mail apps ignore most other CSS.
- `src/index.tsx`: `renderEmail(name, data, context)` gives the subject, the
  HTML and the same words as plain text.

- `src/auth.tsx`: the login emails Supabase sends. After changing it or the
  layout, run `pnpm --filter @lynx/emails auth`, which writes them to
  `supabase/templates/` (a test fails when that is forgotten).

`apps/api` sends them (`src/modules/emails/`). The deployed API can't load
workspace TypeScript (KL-19), so this package is compiled to `dist/`: by
`pnpm install`, by `pnpm build`, and while `pnpm dev` runs.

See them at `/admin/emails` in the app. To add one: a template with a sample
here, its kind in `packages/shared/src/emails.ts` and in the database's
`emails_kind_check`.

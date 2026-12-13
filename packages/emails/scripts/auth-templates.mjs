/**
 * Writes Supabase Auth's emails (src/auth.tsx) to supabase/templates/, for
 * supabase/config.toml. Run: pnpm --filter @lynx/emails auth
 * (src/auth.test.ts fails when they are out of date.)
 */
import { mkdirSync, writeFileSync } from "node:fs"

import { AUTH_EMAIL_NAMES, renderAuthEmail } from "../dist/auth.js"

const folder = new URL("../../../supabase/templates/", import.meta.url)
mkdirSync(folder, { recursive: true })
for (const name of AUTH_EMAIL_NAMES) {
  writeFileSync(new URL(`${name}.html`, folder), `${(await renderAuthEmail(name)).html}\n`)
  console.log(`✓ supabase/templates/${name}.html`)
}

import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { AUTH_EMAIL_NAMES, renderAuthEmail } from "./auth.js"

describe.each(AUTH_EMAIL_NAMES)("the %s email", (name) => {
  it("is the one in supabase/templates (else run: pnpm --filter @lynx/emails auth)", async () => {
    const file = new URL(`../../../supabase/templates/${name}.html`, import.meta.url)
    const { html } = await renderAuthEmail(name)
    expect(readFileSync(file, "utf8").replaceAll("\r\n", "\n")).toBe(`${html}\n`)
  })

  it("keeps Supabase's fields as they are", async () => {
    const { html } = await renderAuthEmail(name)
    expect(html).toContain('href="{{ .RedirectTo }}&amp;token_hash={{ .TokenHash }}&amp;type=')
  })
})

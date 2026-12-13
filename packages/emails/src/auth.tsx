/**
 * The emails Supabase Auth sends itself (ADR 0016). Supabase fills in its own
 * `{{ … }}` fields, so `pnpm --filter @lynx/emails auth` writes these to
 * supabase/templates/ as files. Each link leads to /auth/confirm, where a
 * button uses the token: mail scanners open every link and would use it up.
 */
import { renderDocument, type RenderedEmail } from "./render.js"
import { ButtonLink, Layout, Paragraph, SmallPrint } from "./ui.js"

/** The app always passes a redirect with a query string (signup-form, password-forms). */
const link = (type: "email" | "recovery") =>
  `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=${type}`

const AUTH_EMAILS = {
  confirmation: {
    subject: "Confirm your email",
    preview: "One click and your Hyperlynx account is ready.",
    body: "Confirm this address to finish creating your Hyperlynx account.",
    action: "Confirm my email",
    type: "email",
    reason: "If you didn't create an account, ignore this email and nothing happens.",
  },
  recovery: {
    subject: "Choose a new password",
    preview: "The link works once, for an hour.",
    body: "Someone asked to reset the password of your Hyperlynx account.",
    action: "Choose a new password",
    type: "recovery",
    reason: "If it wasn't you, ignore this email: your password stays the same.",
  },
} as const

export type AuthEmailName = keyof typeof AUTH_EMAILS
export const AUTH_EMAIL_NAMES = Object.keys(AUTH_EMAILS) as AuthEmailName[]

export async function renderAuthEmail(name: AuthEmailName): Promise<RenderedEmail> {
  const { subject, preview, body, action, type, reason } = AUTH_EMAILS[name]
  const rendered = await renderDocument(
    <Layout
      heading={subject}
      preview={preview}
      webUrl="{{ .SiteURL }}"
      footer={
        <>
          <SmallPrint>{reason}</SmallPrint>
          <SmallPrint>Hyperlynx. Nobody reads replies to this address.</SmallPrint>
        </>
      }
    >
      <Paragraph>{body}</Paragraph>
      <ButtonLink href={link(type)}>{action}</ButtonLink>
      <SmallPrint>The link works once, for an hour.</SmallPrint>
    </Layout>
  )
  return { subject, ...rendered }
}

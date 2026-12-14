import { oneLine, renderDocument, type RenderedEmail } from "./render.js"
import {
  type Content,
  type EmailData,
  SAMPLES,
  TEMPLATE_NAMES,
  TEMPLATES,
  type TemplateName,
} from "./templates.js"
import { Layout, Paragraph, SmallPrint, TextLink } from "./ui.js"

export { SAMPLES, TEMPLATE_NAMES }
export type { EmailData, RenderedEmail, TemplateName }

export type EmailContext = {
  /** This environment's website, e.g. https://lynx-web-pi.vercel.app. */
  webUrl: string
  /** Used only to greet the person. */
  firstName?: string | null
  /** Opens the page that stops this kind of email; null for emails that are always sent. */
  turnOffUrl?: string | null
  /** The sender's postal address, needed by law in job alerts and newsletters. */
  postalAddress?: string | null
}

/** Writes one email: its subject, its HTML and the same as plain text. */
export async function renderEmail<K extends TemplateName>(
  name: K,
  data: EmailData[K],
  context: EmailContext
): Promise<RenderedEmail> {
  const base = context.webUrl.replace(/\/+$/, "")
  const to = (path: string) => `${base}${path.startsWith("/") ? path : `/${path}`}`
  const content: Content = TEMPLATES[name](data, { to })
  const firstName = oneLine(context.firstName ?? "")

  const rendered = await renderDocument(
    <Layout
      heading={oneLine(content.heading)}
      preview={oneLine(content.preview)}
      webUrl={base}
      footer={
        <>
          <SmallPrint>{content.reason}</SmallPrint>
          {context.turnOffUrl ? (
            <SmallPrint>
              <TextLink href={context.turnOffUrl}>Turn off these emails</TextLink>
            </SmallPrint>
          ) : null}
          <SmallPrint>
            Hyperlynx{context.postalAddress ? `, ${oneLine(context.postalAddress)}` : ""}. Nobody
            reads replies to this address.
          </SmallPrint>
        </>
      }
    >
      {firstName ? <Paragraph>Hi {firstName},</Paragraph> : null}
      {content.body}
    </Layout>
  )
  return { subject: oneLine(content.subject).slice(0, 200), ...rendered }
}

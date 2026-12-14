import { render, toPlainText } from "@react-email/render"
import type { ReactElement } from "react"

export type RenderedEmail = { subject: string; html: string; text: string }

/** One line, whatever a job title or company name contains. */
export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim()

/** HTML for mail apps, and the same words as plain text. */
export async function renderDocument(
  element: ReactElement
): Promise<{ html: string; text: string }> {
  const html = await render(element)
  const text = toPlainText(html, {
    wordwrap: 78,
    selectors: [
      { selector: "[data-skip-in-text]", format: "skip" },
      { selector: "h1", options: { uppercase: false } },
      { selector: "a", options: { hideLinkHrefIfSameAsText: true } },
    ],
  })
  return { html, text: text.trim() }
}

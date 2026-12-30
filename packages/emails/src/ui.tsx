/**
 * The building blocks of every email (design skill, "Email"): tables and
 * inline styles, because mail apps ignore most other layout. White ground so
 * it stays readable when a mail app forces its own dark mode, zero radius,
 * hairlines, one mint line at the top, system fonts.
 */
import type { CSSProperties, ReactNode } from "react"

export const COLOURS = {
  ground: "#FFFFFF",
  text: "#131415",
  secondary: "#5F636B",
  hairline: "#E3E5E8",
  mint: "#34D59A",
  black: "#000000",
} as const

const FONT = "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

const body: CSSProperties = {
  margin: 0,
  padding: 0,
  backgroundColor: COLOURS.ground,
  color: COLOURS.text,
  fontFamily: FONT,
}

/** A layout table: no borders, no spacing, hidden from screen readers as a table. */
function Table({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <table
      role="presentation"
      width="100%"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      style={{ borderCollapse: "collapse", ...style }}
    >
      <tbody>{children}</tbody>
    </table>
  )
}

/** The line mail apps show after the subject; the padding keeps body text out of it. */
function PreviewText({ children }: { children: string }) {
  return (
    <div
      // Left out of the plain-text version (see render.ts).
      data-skip-in-text="true"
      style={{ display: "none", overflow: "hidden", maxHeight: 0, maxWidth: 0, opacity: 0 }}
    >
      {children}
      {" ‌​".repeat(60)}
    </div>
  )
}

export type LayoutProps = {
  /** The title in the body: says what happened. */
  heading: string
  /** One sentence for the inbox list. */
  preview: string
  /** Where the logo and links point (this environment's website). */
  webUrl: string
  children: ReactNode
  /** The small print: why they got it and how to stop it. */
  footer: ReactNode
}

export function Layout({ heading, preview, webUrl, children, footer }: LayoutProps) {
  return (
    <html lang="en" dir="ltr">
      <head>
        <meta httpEquiv="Content-Type" content="text/html; charset=UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="x-apple-disable-message-reformatting" />
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
        <title>{heading}</title>
      </head>
      <body style={body}>
        <PreviewText>{preview}</PreviewText>
        <Table style={{ backgroundColor: COLOURS.ground }}>
          <tr>
            <td align="center" style={{ padding: "0 16px" }}>
              <Table style={{ maxWidth: 600, margin: "0 auto", textAlign: "left" }}>
                <tr>
                  <td
                    style={{
                      borderTop: `3px solid ${COLOURS.mint}`,
                      padding: "24px 0",
                      fontSize: 16,
                      fontWeight: 500,
                      letterSpacing: "-0.02em",
                    }}
                  >
                    <a
                      href={webUrl}
                      style={{ color: COLOURS.text, textDecoration: "none" }}
                      data-skip-in-text="true"
                    >
                      hyperlynx
                    </a>
                  </td>
                </tr>
                <tr>
                  <td style={{ padding: "8px 0 32px" }}>
                    <h1
                      style={{
                        margin: "0 0 16px",
                        fontSize: 26,
                        lineHeight: "32px",
                        fontWeight: 400,
                        letterSpacing: "-0.02em",
                        color: COLOURS.text,
                        overflowWrap: "anywhere",
                      }}
                    >
                      {heading}
                    </h1>
                    {children}
                  </td>
                </tr>
                <tr>
                  <td
                    style={{
                      borderTop: `1px solid ${COLOURS.hairline}`,
                      padding: "20px 0 40px",
                    }}
                  >
                    {footer}
                  </td>
                </tr>
              </Table>
            </td>
          </tr>
        </Table>
      </body>
    </html>
  )
}

export function Paragraph({ children }: { children: ReactNode }) {
  return (
    <p
      style={{
        margin: "0 0 16px",
        fontSize: 16,
        lineHeight: "24px",
        color: COLOURS.text,
        overflowWrap: "anywhere",
      }}
    >
      {children}
    </p>
  )
}

/** A heading between the parts of a longer email. */
export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2
      style={{
        margin: "24px 0 8px",
        fontSize: 18,
        lineHeight: "26px",
        fontWeight: 500,
        color: COLOURS.text,
      }}
    >
      {children}
    </h2>
  )
}

export function SmallPrint({ children }: { children: ReactNode }) {
  return (
    <p style={{ margin: "0 0 8px", fontSize: 13, lineHeight: "20px", color: COLOURS.secondary }}>
      {children}
    </p>
  )
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} style={{ color: "inherit", textDecoration: "underline" }}>
      {children}
    </a>
  )
}

/** The one action of the email: a filled table cell, which every mail app draws. */
export function ButtonLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <table
      role="presentation"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      style={{ borderCollapse: "collapse", margin: "24px 0 8px" }}
    >
      <tbody>
        <tr>
          <td style={{ backgroundColor: COLOURS.black }}>
            <a
              href={href}
              style={{
                display: "inline-block",
                padding: "14px 24px",
                fontSize: 16,
                lineHeight: "20px",
                fontWeight: 500,
                color: "#FFFFFF",
                textDecoration: "none",
              }}
            >
              {children}
            </a>
          </td>
        </tr>
      </tbody>
    </table>
  )
}

export type ListItem = {
  title: string
  detail: string
  /** A sentence under the detail, e.g. why a job fits. */
  note?: string
  href: string
  action: string
}

/** Ruled rows: a title, a line of detail and one link each. */
export function ItemList({ items }: { items: ListItem[] }) {
  return (
    <Table style={{ margin: "8px 0 16px" }}>
      {items.map((item) => (
        <tr key={item.href}>
          <td style={{ borderTop: `1px solid ${COLOURS.hairline}`, padding: "16px 0" }}>
            <p
              style={{
                margin: 0,
                fontSize: 16,
                lineHeight: "24px",
                fontWeight: 500,
                overflowWrap: "anywhere",
              }}
            >
              {item.title}
            </p>
            {item.detail ? (
              <p
                style={{
                  margin: "2px 0 8px",
                  fontSize: 14,
                  lineHeight: "20px",
                  color: COLOURS.secondary,
                  overflowWrap: "anywhere",
                }}
              >
                {item.detail}
              </p>
            ) : null}
            {item.note ? (
              <p
                style={{
                  margin: "4px 0 8px",
                  fontSize: 14,
                  lineHeight: "20px",
                  overflowWrap: "anywhere",
                }}
              >
                {item.note}
              </p>
            ) : null}
            <p style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>
              <a href={item.href} style={{ color: COLOURS.text, textDecoration: "underline" }}>
                {item.action}
              </a>
            </p>
          </td>
        </tr>
      ))}
    </Table>
  )
}

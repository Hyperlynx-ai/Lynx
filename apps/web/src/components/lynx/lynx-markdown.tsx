"use client"

import Link from "next/link"
import Markdown, { type Components } from "react-markdown"

/** What Lynx may use: paragraphs, lists, emphasis, inline code and links. */
const ALLOWED = ["p", "strong", "em", "ul", "ol", "li", "a", "code", "br"]

const components: Components = {
  p: ({ children }) => <p className="[overflow-wrap:anywhere]">{children}</p>,
  strong: ({ children }) => <strong className="font-medium text-text-primary">{children}</strong>,
  ul: ({ children }) => <ul className="flex list-disc flex-col gap-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="flex list-decimal flex-col gap-1 pl-5">{children}</ol>,
  code: ({ children }) => <code className="font-mono text-mono">{children}</code>,
  // Only pages of the app become links. Lynx is told never to link other
  // sites (it could invent an address), so any other link stays plain text.
  a: ({ href, children }) =>
    href && /^\/app(\/|$|\?)/.test(href) ? (
      <Link
        href={href}
        className="text-text-primary underline decoration-border-strong underline-offset-4 transition-colors duration-200 ease-standard hover:decoration-text-primary"
      >
        {children}
      </Link>
    ) : (
      <span>{children}</span>
    ),
}

/** Lynx's reply: Markdown without HTML, with links only inside the app. */
export function LynxMarkdown({ children }: { children: string }) {
  return (
    <div className="flex flex-col gap-3 text-body text-text-primary">
      <Markdown allowedElements={ALLOWED} unwrapDisallowed skipHtml components={components}>
        {children}
      </Markdown>
    </div>
  )
}

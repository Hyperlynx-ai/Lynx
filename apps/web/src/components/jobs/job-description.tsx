import { cn } from "@lynx/ui/lib/utils"

type Block =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: string[] }

const BULLET = /^\s*[-•*]\s+/

/** A short line ending in ":" on its own is a heading ("What you'll do:"). */
const isHeading = (line: string) => line.endsWith(":") && line.length <= 60 && !BULLET.test(line)

/**
 * Splits a plain-text job description into headings, paragraphs and bullet
 * lists. Recruiters write plain text (4.2); nothing is parsed as HTML.
 */
export function parseDescription(text: string): Block[] {
  const blocks: Block[] = []
  let paragraph: string[] = []
  let list: string[] = []
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: "paragraph", text: paragraph.join(" ") })
    if (list.length) blocks.push({ kind: "list", items: list })
    paragraph = []
    list = []
  }
  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim()
    if (!line) {
      flush()
    } else if (BULLET.test(line)) {
      if (paragraph.length) flush()
      list.push(line.replace(BULLET, ""))
    } else if (isHeading(line)) {
      flush()
      blocks.push({ kind: "heading", text: line.slice(0, -1) })
    } else {
      if (list.length) flush()
      paragraph.push(line)
    }
  }
  flush()
  return blocks
}

/** A job description in the reading style: 65-75 characters a line, white body text. */
export function JobDescription({ text, className }: { text: string; className?: string }) {
  const blocks = parseDescription(text)
  return (
    <div className={cn("flex max-w-[70ch] flex-col gap-4 text-body text-text-primary", className)}>
      {blocks.map((block, i) =>
        block.kind === "heading" ? (
          <h3 key={i} className="mt-2 text-heading text-text-primary">
            {block.text}
          </h3>
        ) : block.kind === "list" ? (
          <ul key={i} className="flex list-disc flex-col gap-2 pl-5 marker:text-text-secondary">
            {block.items.map((item, j) => (
              <li key={j} className="[overflow-wrap:anywhere]">
                {item}
              </li>
            ))}
          </ul>
        ) : (
          <p key={i} className="[overflow-wrap:anywhere]">
            {block.text}
          </p>
        )
      )}
    </div>
  )
}

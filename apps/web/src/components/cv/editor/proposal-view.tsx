"use client"

import { Badge } from "@lynx/ui/components/badge"
import { diffWords } from "diff"

import { sectionText, type CvSection } from "@lynx/shared/cv-edit"
import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"

/**
 * Lynx's proposal for one section: a word-level diff (removed words struck
 * through in gray, added words underlined in mint), the explanation, any
 * warnings from the honesty checks, and Accept / Reject.
 */
export function ProposalView(props: {
  section: CvSection
  before: unknown
  after: unknown
  explanation: string
  warnings: string[]
  onAccept: () => void
  onReject: () => void
}) {
  const parts = diffWords(
    sectionText(props.section, props.before),
    sectionText(props.section, props.after)
  )
  const changed = parts.some((p) => p.added || p.removed)

  return (
    <div
      className="flex flex-col gap-gap-sm border border-border p-4"
      aria-label="Lynx's suggestion"
    >
      <Badge tone="accent" className="self-start">
        Lynx suggests
      </Badge>
      <p className="text-body text-text-secondary">{props.explanation}</p>
      {changed ? (
        <p className="text-body whitespace-pre-wrap text-text-primary">
          {parts.map((part, i) =>
            part.removed ? (
              <del key={i} className="text-text-secondary line-through">
                {part.value}
              </del>
            ) : part.added ? (
              <ins key={i} className="underline decoration-accent decoration-2 underline-offset-4">
                {part.value}
              </ins>
            ) : (
              <span key={i}>{part.value}</span>
            )
          )}
        </p>
      ) : (
        <p className="text-body text-text-secondary">No changes suggested.</p>
      )}
      {props.warnings.length ? (
        <Notice title="Check before accepting">
          <ul className="flex flex-col gap-1">
            {props.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
      <div className="flex flex-wrap gap-gap-md">
        {changed ? (
          <Button type="button" variant="heroSecondary" onClick={props.onAccept}>
            Accept
          </Button>
        ) : null}
        <Button type="button" variant="link" onClick={props.onReject}>
          {changed ? "Reject" : "Close"}
        </Button>
      </div>
    </div>
  )
}

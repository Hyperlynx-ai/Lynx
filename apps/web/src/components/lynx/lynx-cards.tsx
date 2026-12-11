"use client"

import { diffWords } from "diff"
import Link from "next/link"
import { useState } from "react"

import { CV_SECTIONS, sectionText } from "@lynx/shared/cv-edit"
import { FACT_CATEGORIES } from "@lynx/shared/facts"
import { INTERVIEW_MINUTES, INTERVIEW_TRACKS } from "@lynx/shared/interviews"
import type { LynxCard, LynxCardAction } from "@lynx/shared/lynx"
import { Badge } from "@lynx/ui/components/badge"
import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"

/** Acts on a card of a saved reply; resolves to null, or the API's reason it couldn't. */
export type CardAct = (action: LynxCardAction["action"]) => Promise<string | null>

const PROBLEMS: Record<string, string> = {
  cv_changed: "Your CV changed after Lynx drafted this. Ask Lynx again for a fresh draft.",
  cv_not_found: "That CV is gone, so there's nothing to apply.",
  fact_gone: "That fact was deleted, so there's nothing to undo.",
  fact_edited: "You changed this fact since. Edit it in What Lynx knows instead.",
  already_done: "This was already done. Reload to see it.",
}

const categoryLabel = (category: string) =>
  FACT_CATEGORIES[category as keyof typeof FACT_CATEGORIES] ?? "Fact"

/** The card's frame: a hairline box in the stream (skill: Lynx chat, 7.2). */
function Frame({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section aria-label={label} className="flex flex-col gap-gap-sm border border-border p-4">
      {children}
    </section>
  )
}

/** Runs an action once, keeping the button disabled meanwhile and the reason it failed. */
function useAction(act: CardAct | undefined) {
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const run = async (action: LynxCardAction["action"]) => {
    if (!act || pending) return
    setPending(true)
    setProblem(null)
    const reason = await act(action)
    setPending(false)
    if (reason) setProblem(PROBLEMS[reason] ?? "Couldn't do that. Try again in a moment.")
  }
  const message = problem ? (
    <p role="alert" className="text-small text-error">
      {problem}
    </p>
  ) : null
  return { pending, run, message }
}

function Jobs({ card }: { card: Extract<LynxCard, { kind: "jobs" }> }) {
  return (
    <Frame label="Opportunities Lynx found">
      <Badge tone="accent" className="self-start">
        Lynx found
      </Badge>
      <ol className="flex flex-col">
        {card.items.map((item) => (
          <li key={item.id} className="border-t border-border py-3 first:border-t-0 first:pt-0">
            <Link
              href={`/app/opportunities/${item.id}`}
              className="text-label [overflow-wrap:anywhere] text-text-primary underline-offset-4 hover:underline"
            >
              {item.title}
            </Link>
            {item.company || item.place ? (
              <p className="text-small text-text-secondary">
                {[item.company, item.place].filter(Boolean).join(" · ")}
              </p>
            ) : null}
            {item.reason ? (
              <p className="mt-1 text-small text-text-secondary">{item.reason}</p>
            ) : null}
          </li>
        ))}
      </ol>
    </Frame>
  )
}

function Fact({
  card,
  act,
}: {
  card: Extract<LynxCard, { kind: "fact" | "fact_changed" }>
  act?: CardAct
}) {
  const { pending, run, message } = useAction(act)
  const undone = card.status === "undone"
  const saved = card.kind === "fact" ? card.text : card.after
  return (
    <Frame label={card.kind === "fact" ? "Fact Lynx saved" : "Fact Lynx changed"}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={undone ? "neutral" : "accent"}>
          {undone ? "Undone" : card.kind === "fact" ? "Lynx saved" : "Lynx updated"}
        </Badge>
        <span className="text-small text-text-secondary">{categoryLabel(card.category)}</span>
      </div>
      {card.kind === "fact_changed" ? (
        <p className="text-body [overflow-wrap:anywhere] text-text-secondary">
          <span className="sr-only">Before: </span>
          <del className="line-through">{card.before}</del>
        </p>
      ) : null}
      <p
        className={
          undone
            ? "text-body [overflow-wrap:anywhere] text-text-secondary line-through"
            : "text-body [overflow-wrap:anywhere] text-text-primary"
        }
      >
        {card.kind === "fact_changed" ? <span className="sr-only">Now: </span> : null}
        {saved}
      </p>
      <div className="flex flex-wrap items-center gap-gap-md text-small">
        {undone ? (
          <span className="text-text-secondary">
            {card.kind === "fact" ? "Lynx won't use this." : "Lynx put back what it had."}
          </span>
        ) : act ? (
          <Button type="button" variant="link" disabled={pending} onClick={() => void run("undo")}>
            Undo
          </Button>
        ) : null}
        <Link
          href="/app/profile"
          className="text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
        >
          What Lynx knows
        </Link>
      </div>
      {message}
    </Frame>
  )
}

function CvEdit({ card, act }: { card: Extract<LynxCard, { kind: "cv_edit" }>; act?: CardAct }) {
  const { pending, run, message } = useAction(act)
  const parts = diffWords(
    sectionText(card.section, card.before),
    sectionText(card.section, card.after)
  )
  const editor = `/app/cv/${card.cvId}/edit`
  return (
    <Frame label={`CV edit Lynx drafted: ${CV_SECTIONS[card.section]}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={card.status === "dismissed" ? "neutral" : "accent"}>
          {card.status === "applied"
            ? "Applied"
            : card.status === "dismissed"
              ? "Dismissed"
              : "Lynx suggests"}
        </Badge>
        <span className="text-small text-text-secondary">{CV_SECTIONS[card.section]}</span>
      </div>
      {card.status === "dismissed" ? null : (
        <>
          <p className="text-body text-text-secondary">{card.explanation}</p>
          <p className="text-body [overflow-wrap:anywhere] whitespace-pre-wrap text-text-primary">
            {parts.map((part, i) =>
              part.removed ? (
                <del key={i} className="text-text-secondary line-through">
                  {part.value}
                </del>
              ) : part.added ? (
                <ins
                  key={i}
                  className="underline decoration-accent decoration-2 underline-offset-4"
                >
                  {part.value}
                </ins>
              ) : (
                <span key={i}>{part.value}</span>
              )
            )}
          </p>
          {card.warnings.length && card.status === "proposed" ? (
            <Notice title="Check before applying">
              <ul className="flex flex-col gap-1">
                {card.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Notice>
          ) : null}
        </>
      )}
      <div className="flex flex-wrap items-center gap-gap-md">
        {card.status === "proposed" && act ? (
          <>
            <Button
              type="button"
              variant="heroSecondary"
              disabled={pending}
              onClick={() => void run("apply")}
            >
              Apply to my CV
            </Button>
            <Button
              type="button"
              variant="link"
              disabled={pending}
              onClick={() => void run("dismiss")}
            >
              Dismiss
            </Button>
          </>
        ) : null}
        {card.status === "applied" ? (
          <span className="text-small text-text-secondary">
            Saved as version {card.savedVersion}.
          </span>
        ) : null}
        <Link
          href={editor}
          className="text-small text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"
        >
          Open the CV editor
        </Link>
      </div>
      {message}
    </Frame>
  )
}

function Interview({ card }: { card: Extract<LynxCard, { kind: "interview" }> }) {
  return (
    <Frame label="Practice interview">
      <Badge tone="accent" className="self-start">
        Practice interview
      </Badge>
      <p className="text-body text-text-primary">
        {INTERVIEW_TRACKS[card.track]}, with Lynx by voice, for about {INTERVIEW_MINUTES} minutes.
      </p>
      <div className="flex flex-wrap items-center gap-gap-md">
        <Button asChild variant="heroSecondary">
          <Link href={card.href}>Start practising</Link>
        </Button>
        <span className="text-small text-text-secondary">
          {card.left === 1 ? "1 practice" : `${card.left} practices`} left today
        </span>
      </div>
    </Frame>
  )
}

/**
 * What Lynx did in a reply (7.2): the jobs it found, a fact it saved or
 * changed (with Undo), a CV edit it drafted (Apply or Dismiss) and a practice
 * interview. While the reply streams there is no `act`: the buttons come
 * once it is saved.
 */
export function LynxCards({
  cards,
  act,
}: {
  cards: LynxCard[]
  act?: (index: number, action: LynxCardAction["action"]) => Promise<string | null>
}) {
  if (!cards.length) return null
  return (
    <div className="flex flex-col gap-gap-sm">
      {cards.map((card, i) => {
        const onAct = act ? (action: LynxCardAction["action"]) => act(i, action) : undefined
        switch (card.kind) {
          case "jobs":
            return <Jobs key={i} card={card} />
          case "fact":
          case "fact_changed":
            return <Fact key={i} card={card} act={onAct} />
          case "cv_edit":
            return <CvEdit key={i} card={card} act={onAct} />
          case "interview":
            return <Interview key={i} card={card} />
        }
      })}
    </div>
  )
}

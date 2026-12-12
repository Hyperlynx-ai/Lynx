"use client"

import { diffWords } from "diff"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useState } from "react"

import { COUNTRIES } from "@lynx/shared/candidate"
import { CV_SECTIONS, sectionText } from "@lynx/shared/cv-edit"
import { FACT_CATEGORIES } from "@lynx/shared/facts"
import { INTERVIEW_MINUTES, INTERVIEW_TRACKS } from "@lynx/shared/interviews"
import type { LynxCard, LynxCardAction } from "@lynx/shared/lynx"
import { POSTING_TYPES, SENIORITIES } from "@lynx/shared/postings"
import { PROFILE_VIEWS_PER_DAY } from "@lynx/shared/search"
import { Badge } from "@lynx/ui/components/badge"
import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"

import { yearsText } from "@/components/recruiter/candidate-card"
import { LYNX_AREAS } from "@/lib/lynx/areas"

/** Acts on a card of a saved reply; resolves to null, or the API's reason it couldn't. */
export type CardAct = (action: LynxCardAction["action"]) => Promise<string | null>

const PROBLEMS: Record<string, string> = {
  cv_changed: "Your CV changed after Lynx drafted this. Ask Lynx again for a fresh draft.",
  cv_not_found: "That CV is gone, so there's nothing to apply.",
  fact_gone: "That fact was deleted, so there's nothing to undo.",
  fact_edited: "You changed this fact since. Edit it in What Lynx knows instead.",
  already_done: "This was already done. Reload to see it.",
  job_changed: "The job changed after Lynx drafted this. Ask Lynx again for a fresh draft.",
  job_not_found: "That job is gone, so there's nothing to apply.",
  cannot_publish:
    "This job is live, so it can't be saved like this: the description is too short, or the apply-by date has passed. Change it on the job's page.",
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
function useAction(act: CardAct | undefined, onDone?: () => void) {
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const run = async (action: LynxCardAction["action"]) => {
    if (!act || pending) return
    setPending(true)
    setProblem(null)
    const reason = await act(action)
    setPending(false)
    if (!reason) onDone?.()
    else setProblem(PROBLEMS[reason] ?? "Couldn't do that. Try again in a moment.")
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

/** What changed, word by word: removed words struck through, new ones underlined in mint. */
function WordDiff({ before, after }: { before: string; after: string }) {
  return (
    <p className="text-body [overflow-wrap:anywhere] whitespace-pre-wrap text-text-primary">
      {diffWords(before, after).map((part, i) =>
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
  )
}

const quietLink =
  "text-small text-text-secondary underline-offset-4 hover:text-text-primary hover:underline"

function CvEdit({ card, act }: { card: Extract<LynxCard, { kind: "cv_edit" }>; act?: CardAct }) {
  const { pending, run, message } = useAction(act)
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
          <WordDiff
            before={sectionText(card.section, card.before)}
            after={sectionText(card.section, card.after)}
          />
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
        <Link href={editor} className={quietLink}>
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

function Candidates({ card }: { card: Extract<LynxCard, { kind: "candidates" }> }) {
  const search = new URLSearchParams({ q: card.query })
  if (card.postingId) search.set("job", card.postingId)
  const all = `/recruiter/search?${search}`
  const more = card.total > (card.items?.length ?? 0)
  return (
    <Frame label="Candidates Lynx found">
      <div className="flex flex-col items-start gap-2">
        <Badge tone={card.items?.length ? "accent" : "neutral"}>
          {card.items?.length ? "Lynx found" : "Lynx searched"}
        </Badge>
        <p className="text-small [overflow-wrap:anywhere] text-text-secondary">“{card.query}”</p>
      </div>
      {card.items?.length ? (
        <ol className="flex flex-col">
          {card.items.map((person) => (
            <li key={person.id} className="border-t border-border py-3 first:border-t-0 first:pt-0">
              <div className="flex flex-wrap items-center gap-2">
                {/* Never prefetched: opening a profile is logged and counted. */}
                <Link
                  href={`/recruiter/candidates/${person.id}?search=${card.searchId}`}
                  prefetch={false}
                  className="text-label [overflow-wrap:anywhere] text-text-primary underline-offset-4 hover:underline"
                >
                  {person.name}
                </Link>
                {person.verified ? (
                  <Badge tone="accent" dot>
                    Lynx Verified
                  </Badge>
                ) : null}
              </div>
              <p className="text-small [overflow-wrap:anywhere] text-text-secondary">
                {[person.headline, yearsText(person.yearsExperience), person.location]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {person.skills.length ? (
                <p className="mt-1 text-small [overflow-wrap:anywhere] text-text-secondary">
                  {person.skills.join(", ")}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-body text-text-secondary">
          {card.items
            ? "Nobody from this search can be found any more."
            : "These results are no longer kept. Run the search again to see who fits now."}
        </p>
      )}
      <div className="flex flex-wrap items-baseline gap-x-gap-md gap-y-2 text-small">
        <Link
          href={all}
          prefetch={false}
          className="text-text-primary underline decoration-border-strong underline-offset-4 transition-colors duration-200 ease-standard hover:decoration-text-primary"
        >
          {card.items?.length
            ? more
              ? `See all ${card.total} in Candidates`
              : "Open in Candidates"
            : "Search again"}
        </Link>
        {card.items?.length ? (
          <span className="text-text-secondary">
            Opening a profile uses one of your {PROFILE_VIEWS_PER_DAY} a day.
          </span>
        ) : null}
      </div>
    </Frame>
  )
}

/** Requirements a job may not ask for, which Lynx left out of its draft (AI-05). */
function LeftOut({ items }: { items: string[] }) {
  if (!items.length) return null
  return (
    <Notice title={`Lynx left out ${items.join(", ")}`}>
      Hyperlynx doesn&apos;t allow requirements about age, gender, nationality, religion or similar.
    </Notice>
  )
}

/**
 * Refreshes the page behind the panel. Not Lynx's own page: nothing else on it
 * shows the job, and its address has changed since it loaded (?chat=), so a
 * refresh would start it again from the top.
 */
function useRefreshBehind() {
  const router = useRouter()
  const pathname = usePathname()
  return () => {
    if (pathname !== LYNX_AREAS.recruiter.page) router.refresh()
  }
}

const DRAFTED = { proposed: "Lynx drafted", applied: "Saved as a draft", dismissed: "Dismissed" }
const REWRITTEN = { proposed: "Lynx suggests", applied: "Applied", dismissed: "Dismissed" }

function JobDraft({
  card,
  act,
}: {
  card: Extract<LynxCard, { kind: "job_draft" }>
  act?: CardAct
}) {
  // The jobs list behind the panel gets the new draft.
  const { pending, run, message } = useAction(act, useRefreshBehind())
  const { job } = card
  const country = job.country ? (COUNTRIES[job.country as keyof typeof COUNTRIES] ?? null) : null
  return (
    <Frame label={`Job Lynx drafted: ${job.title}`}>
      <div className="flex flex-col items-start gap-2">
        <Badge tone={card.status === "dismissed" ? "neutral" : "accent"}>
          {DRAFTED[card.status]}
        </Badge>
        <p className="text-label [overflow-wrap:anywhere] text-text-primary">{job.title}</p>
        <p className="text-small text-text-secondary">
          {[
            POSTING_TYPES[job.employmentType],
            SENIORITIES[job.seniority],
            [job.city, country].filter(Boolean).join(", "),
            job.remote ? "Remote" : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      {card.status === "proposed" ? (
        <>
          <p className="text-body [overflow-wrap:anywhere] whitespace-pre-wrap text-text-primary">
            {job.description}
          </p>
          <LeftOut items={card.leftOut} />
        </>
      ) : null}
      <div className="flex flex-wrap items-center gap-gap-md">
        {card.status === "proposed" && act ? (
          <>
            <Button
              type="button"
              variant="heroSecondary"
              disabled={pending}
              onClick={() => void run("apply")}
            >
              Save as a draft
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
        {card.status === "applied" && card.postingId ? (
          <>
            <span className="text-small text-text-secondary">
              Add the pay, an apply-by date and questions before you publish it.
            </span>
            <Link href={`/recruiter/jobs/${card.postingId}`} className={quietLink}>
              Open the job
            </Link>
          </>
        ) : null}
      </div>
      {message}
    </Frame>
  )
}

function JobEdit({ card, act }: { card: Extract<LynxCard, { kind: "job_edit" }>; act?: CardAct }) {
  // The job's page may be open beside the panel: its form takes the new text.
  const { pending, run, message } = useAction(act, useRefreshBehind())
  return (
    <Frame label={`Description Lynx rewrote: ${card.title}`}>
      <div className="flex flex-col items-start gap-2">
        <Badge tone={card.status === "dismissed" ? "neutral" : "accent"}>
          {REWRITTEN[card.status]}
        </Badge>
        <p className="text-label [overflow-wrap:anywhere] text-text-primary">{card.title}</p>
      </div>
      {card.status === "proposed" ? (
        <>
          <WordDiff before={card.before} after={card.after} />
          <LeftOut items={card.leftOut} />
          {card.live ? (
            <p className="text-small text-text-secondary">
              This job is live: candidates see the new description at once.
            </p>
          ) : null}
        </>
      ) : null}
      <div className="flex flex-wrap items-center gap-gap-md">
        {card.status === "proposed" && act ? (
          <>
            <Button
              type="button"
              variant="heroSecondary"
              disabled={pending}
              onClick={() => void run("apply")}
            >
              Apply to the job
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
            {card.live ? "Saved and live." : "Saved."}
          </span>
        ) : null}
        <Link href={`/recruiter/jobs/${card.postingId}`} className={quietLink}>
          Open the job
        </Link>
      </div>
      {message}
    </Frame>
  )
}

/**
 * What Lynx did in a reply (7.2): the jobs it found, a fact it saved or
 * changed (with Undo), a CV edit it drafted (Apply or Dismiss) and a practice
 * interview; for recruiters (7.4) the candidates it found, a job it drafted
 * and a description it rewrote. While the reply streams there is no `act`: the buttons come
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
          case "candidates":
            return <Candidates key={i} card={card} />
          case "job_draft":
            return <JobDraft key={i} card={card} act={onAct} />
          case "job_edit":
            return <JobEdit key={i} card={card} act={onAct} />
        }
      })}
    </div>
  )
}

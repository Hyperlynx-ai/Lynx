import Link from "next/link"
import type { ReactNode } from "react"

import { COUNTRIES, EXPERIENCE_LEVELS } from "@lynx/shared/candidate"
import { fitLabel } from "@lynx/shared/search"
import { Badge } from "@lynx/ui/components/badge"
import { Button } from "@lynx/ui/components/button"
import { Card } from "@lynx/ui/components/card"

import type { CandidateResult } from "@/lib/recruiter/search"

/** A search result, or a candidate on a shortlist (no fit or reason there). */
export type CardCandidate = Omit<CandidateResult, "rank" | "fit" | "reason"> & {
  fit?: number | null
  reason?: string | null
}

const FIT = {
  strong: { label: "Strong fit", tone: "accent" },
  good: { label: "Good fit", tone: "neutral" },
  partial: { label: "Partial fit", tone: "neutral" },
} as const

/** Skill chips on a card (the skill: three to five). */
const SKILLS = 5

const years = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 })

/** "NB" for "Nia B.", "O" for "Oli". */
export function initials(shortName: string) {
  return shortName
    .split(/\s+/)
    .map((part) => part.replace(/[^\p{L}\p{N}]/gu, "").charAt(0))
    .join("")
    .slice(0, 2)
    .toUpperCase()
}

/** "4.5 years", "1 year", "Under a year". */
export function yearsText(value: number | null) {
  if (value === null) return null
  if (value < 1) return "Under a year"
  return `${years.format(value)} ${value === 1 ? "year" : "years"}`
}

const countryName = (code: string) => COUNTRIES[code as keyof typeof COUNTRIES] ?? code

/**
 * One candidate in a recruiter's search results or on a shortlist (skill:
 * candidate card): first name and initial, what they do and where, Lynx
 * Verified and their interview score, a few skills, Lynx's reason, where they
 * want to work, and "View profile" (6.3: opening it may use one of the day's
 * views) with any other `actions` beside it.
 */
export function CandidateCard({
  c,
  href,
  actions,
}: {
  c: CardCandidate
  /** The full profile. Never prefetched: opening a profile is logged and counted. */
  href?: string
  actions?: ReactNode
}) {
  const fit = fitLabel(c.fit ?? null)
  const what = c.headline ?? (c.targetRoles.length ? c.targetRoles.join(", ") : null)
  // Years worked from the CV's dates; the level they chose when the CV has none.
  const experience =
    c.yearsExperience !== null
      ? `${yearsText(c.yearsExperience)} of experience`
      : c.experienceLevel
        ? `Experience: ${EXPERIENCE_LEVELS[c.experienceLevel as keyof typeof EXPERIENCE_LEVELS]}`
        : null
  const facts = experience ? [experience] : []

  return (
    <li className="flex">
      <Card className="w-full gap-4">
        {fit || c.verified || c.score !== null ? (
          <div className="flex flex-wrap items-center gap-2">
            {fit ? (
              <Badge tone={FIT[fit].tone} dot>
                {FIT[fit].label}
              </Badge>
            ) : null}
            {c.verified ? (
              <Badge tone="accent" dot>
                Lynx Verified
              </Badge>
            ) : null}
            {c.score !== null ? (
              <Badge>
                Interview score <span className="ml-1 font-mono text-mono tabular">{c.score}</span>
              </Badge>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-start gap-gap-sm">
          <span
            aria-hidden="true"
            className="flex size-10 shrink-0 items-center justify-center bg-neutral-tint text-label text-text-primary"
          >
            {initials(c.shortName)}
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <h3 className="text-heading [overflow-wrap:anywhere] text-text-primary">
              {c.shortName}
            </h3>
            {what || c.location ? (
              <p className="line-clamp-2 text-body [overflow-wrap:anywhere] text-text-secondary">
                {what ? <span className="text-text-primary">{what}</span> : null}
                {what && c.location ? " · " : null}
                {c.location}
              </p>
            ) : null}
          </div>
        </div>

        {facts.length || c.skills.length ? (
          <ul className="flex flex-wrap gap-2" aria-label="Experience and skills">
            {facts.map((fact) => (
              <li key={fact}>
                <Badge>{fact}</Badge>
              </li>
            ))}
            {c.skills.slice(0, SKILLS).map((skill) => (
              <li key={skill} className="max-w-full">
                <Badge className="max-w-full truncate">{skill}</Badge>
              </li>
            ))}
          </ul>
        ) : null}

        {c.reason ? (
          <p className="bg-neutral-tint p-3 text-body text-text-secondary">
            <span className="font-medium text-text-primary">Lynx: </span>
            {c.reason}
          </p>
        ) : null}

        <div className="mt-auto flex flex-col gap-gap-sm pt-1">
          {c.countries.length ? (
            <p className="text-small [overflow-wrap:anywhere] text-text-secondary">
              Wants to work in {c.countries.map(countryName).join(", ")}
            </p>
          ) : null}
          {href || actions ? (
            <div className="flex items-center justify-between gap-gap-sm">
              {href ? (
                <Button asChild variant="heroSecondary">
                  <Link href={href} prefetch={false} aria-label={`View ${c.shortName}'s profile`}>
                    View profile
                  </Link>
                </Button>
              ) : (
                <span />
              )}
              {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
            </div>
          ) : null}
        </div>
      </Card>
    </li>
  )
}

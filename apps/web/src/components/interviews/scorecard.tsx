import {
  type InterviewTrack,
  SCORE_SKILLS,
  type Scorecard,
  VERIFIED_MIN_SCORE,
} from "@lynx/shared/interviews"
import { Badge } from "@lynx/ui/components/badge"
import { Panel } from "@lynx/ui/components/panel"

import { day } from "@/lib/interviews/copy"

import { SkillMeter } from "./skill-meter"

type Props = {
  scorecard: Scorecard
  track: InterviewTrack
  kind: "practice" | "verification" | "job"
  verifiedUntil: string | null
  shared: boolean
  /** Proctoring flags holding the badge (5.6). */
  hold?: "under_review" | "upheld" | null
}

/**
 * Lynx's scorecard for one interview (roadmap 5.4): the overall score, the
 * track's five skills with the candidate's own words as evidence, strengths,
 * things to work on, and per question what a stronger answer would add. No
 * verdict: the scores are guidance, people decide (policy AI-05).
 */
export function ScorecardView({ scorecard, track, kind, verifiedUntil, shared, hold }: Props) {
  const labels: Record<string, string> = SCORE_SKILLS[track]
  const passed = scorecard.overall >= VERIFIED_MIN_SCORE
  return (
    <div className="flex flex-col gap-gap-md">
      <div className="flex flex-wrap items-baseline gap-x-gap-md gap-y-2">
        <p className="text-text-primary">
          <span className="font-mono text-title tabular">{scorecard.overall}</span>
          <span className="font-mono text-mono text-text-secondary"> / 100</span>
        </p>
        {verifiedUntil ? (
          <Badge tone="accent" dot>
            Lynx Verified until {day(verifiedUntil)}
          </Badge>
        ) : kind !== "verification" ? null : passed && hold === "under_review" ? (
          <Badge tone="warning" dot>
            Lynx Verified after review
          </Badge>
        ) : passed && hold === "upheld" ? (
          <Badge>No Lynx Verified: flags upheld</Badge>
        ) : (
          <Badge>Lynx Verified needs {VERIFIED_MIN_SCORE} or more</Badge>
        )}
        {kind === "verification" ? (
          <Badge>
            {shared && hold !== "upheld" ? "Scores shared with recruiters" : "Not shared"}
          </Badge>
        ) : null}
      </div>
      <p className="max-w-[62ch] text-small text-text-secondary">
        The average of five skills, each scored 1 to 5 by Lynx from what you said. The quotes come
        from the written transcript, so a word may be off. Recruiters only ever see the scores, and
        they make their own decisions.
      </p>

      <ul className="flex flex-col border-t border-border">
        {scorecard.skills.map((s) => {
          const label = labels[s.skill] ?? s.skill
          return (
            <li key={s.skill} className="flex flex-col gap-2 border-b border-border-subtle py-4">
              <div className="flex flex-wrap items-center justify-between gap-gap-sm">
                <span className="text-label text-text-primary">{label}</span>
                <SkillMeter score={s.score} label={label} />
              </div>
              <p className="max-w-[62ch] text-body text-text-secondary">{s.note}</p>
              {s.evidence ? (
                <p className="max-w-[62ch] text-small [overflow-wrap:anywhere] text-text-secondary">
                  You said: “{s.evidence}”
                </p>
              ) : null}
            </li>
          )
        })}
      </ul>

      {scorecard.strengths.length || scorecard.improvements.length ? (
        <div className="grid gap-gap-md md:grid-cols-2">
          <Panel className="flex flex-col gap-gap-sm">
            <h3 className="text-heading text-text-primary">What went well</h3>
            <List items={scorecard.strengths} empty="Nothing stood out this time." />
          </Panel>
          <Panel className="flex flex-col gap-gap-sm">
            <h3 className="text-heading text-text-primary">What to work on</h3>
            <List items={scorecard.improvements} empty="Nothing in particular." />
          </Panel>
        </div>
      ) : null}

      {scorecard.questions.length ? (
        <section aria-labelledby="questions-heading" className="flex flex-col gap-gap-sm">
          <h3 id="questions-heading" className="mt-4 text-heading text-text-primary">
            Question by question
          </h3>
          <ol className="flex flex-col border-t border-border">
            {scorecard.questions.map((q) => (
              <li
                key={q.n}
                className="grid gap-x-gap-sm gap-y-1 border-b border-border-subtle py-3 md:grid-cols-[14rem_1fr]"
              >
                <span className="min-w-0 text-label text-text-primary">
                  {q.n}. {q.topic}
                </span>
                <p className="min-w-0 text-body text-text-secondary">{q.stronger}</p>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  )
}

function List({ items, empty }: { items: string[]; empty: string }) {
  if (!items.length) return <p className="text-body text-text-secondary">{empty}</p>
  return (
    <ul className="flex flex-col gap-2">
      {items.map((item) => (
        <li key={item} className="text-body text-text-secondary">
          {item}
        </li>
      ))}
    </ul>
  )
}

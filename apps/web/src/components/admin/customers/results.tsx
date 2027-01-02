import Link from "next/link"

import { resultTitle } from "@lynx/shared/results"
import { Badge } from "@lynx/ui/components/badge"

import { shortDate } from "@/lib/intake/dates"
import type { Check, Result } from "@/lib/results/api"

export const points = (n: number) => (n === 1 ? "1 point to check" : `${n} points to check`)

function State({ result }: { result: Result }) {
  const { state, draft } = result
  if (state === "ready" && draft) {
    return draft.openChecks ? (
      <Badge tone="warning">{points(draft.openChecks)}</Badge>
    ) : (
      <Badge tone="accent">Nothing open</Badge>
    )
  }
  if (state === "failed") return <Badge tone="error">Couldn&apos;t be written</Badge>
  if (state === "waiting") return <Badge>Waits for the customer</Badge>
  return <Badge>{draft ? "New draft tonight" : "Written tonight"}</Badge>
}

/** The five things a Core customer gets, and where the draft of each stands. */
export function ResultList({ customer, results }: { customer: string; results: Result[] }) {
  return (
    <div className="flex flex-col gap-gap-sm">
      <p className="max-w-[62ch] text-body text-text-secondary">
        Lynx writes these at night from what the customer told us. Only our team sees the drafts.
      </p>
      <ul className="border-t border-border">
        {results.map((result) => (
          <li
            key={result.item}
            className="flex flex-col items-start gap-2 border-b border-border py-4 md:flex-row md:items-center md:justify-between md:gap-gap-md"
          >
            <div className="flex min-w-0 flex-col gap-1">
              <Link
                href={`/admin/customers/${customer}/results/${result.item}`}
                className="text-label [overflow-wrap:anywhere] text-text-primary underline underline-offset-4"
              >
                {resultTitle(result.kind, result.role)}
              </Link>
              {result.draft ? (
                <p className="text-small text-text-secondary">
                  Draft {result.draft.version}, {shortDate(result.draft.writtenAt)}
                </p>
              ) : null}
            </div>
            <State result={result} />
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The sentences somebody has to look at before anything else. */
export function OpenPoints({ checks }: { checks: Check[] }) {
  const open = checks.filter((check) => check.verdict === "open")
  if (!open.length) {
    return (
      <p className="max-w-[62ch] text-body text-text-secondary">
        Nothing. Lynx found a source for everything it says about the customer. Read the draft all
        the same: a source can be misread.
      </p>
    )
  }
  return (
    <ul className="border-t border-border">
      {open.map((check, i) => (
        <li key={i} className="flex flex-col gap-1 border-b border-border py-4">
          <p className="text-small text-text-secondary">{check.where}</p>
          <p className="max-w-[75ch] text-body [overflow-wrap:anywhere] text-text-primary">
            {check.text}
          </p>
          {check.note ? (
            <p className="max-w-[75ch] text-body [overflow-wrap:anywhere] text-warning">
              {check.note}
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

/** Each sentence with the customer's own words behind it. */
export function Sources({ checks }: { checks: Check[] }) {
  const backed = checks.filter((check) => check.verdict === "backed")
  const advice = checks.filter((check) => check.verdict === "advice").length
  return (
    <div className="flex flex-col gap-gap-md">
      {advice ? (
        <p className="max-w-[62ch] text-body text-text-secondary">
          {advice === 1 ? "1 sentence is" : `${advice} sentences are`} advice and claim nothing
          about the customer, so they aren&apos;t listed here.
        </p>
      ) : null}
      <ul className="border-t border-border">
        {backed.map((check, i) => (
          <li
            key={i}
            className="grid gap-x-gap-md gap-y-2 border-b border-border py-4 md:grid-cols-2"
          >
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-small text-text-secondary">{check.where}</p>
              <p className="text-body [overflow-wrap:anywhere] text-text-primary">{check.text}</p>
            </div>
            <ul className="flex min-w-0 flex-col gap-1 text-small [overflow-wrap:anywhere] text-text-secondary">
              {check.evidence.map((line, n) => (
                <li key={n}>{line}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  )
}

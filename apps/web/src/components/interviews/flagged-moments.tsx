import type { ReactNode } from "react"

import { clock } from "@/lib/interviews/copy"

export type FlaggedMoment = {
  kind: string
  label: string
  at: number
  durationS: number
  snapshotUrl: string | null
  snapshotDeleted: boolean
}

/** "8 s" or "2 min 5 s". */
export function lasted(seconds: number): string {
  if (seconds < 60) return `${seconds} s`
  const s = seconds % 60
  return `${Math.floor(seconds / 60)} min${s ? ` ${s} s` : ""}`
}

/**
 * The flagged moments of a proctored interview (chunk 5.6), in time order:
 * when (into the recording), what and for how long, and the small picture of
 * the camera when there is one. `action` adds a control per moment (the
 * admin's "Jump to" button).
 */
export function FlaggedMoments({
  moments,
  action,
}: {
  moments: FlaggedMoment[]
  action?: (moment: FlaggedMoment) => ReactNode
}) {
  return (
    <ol className="flex flex-col border-t border-border">
      {moments.map((m, n) => (
        <li
          key={n}
          className="grid items-center gap-x-gap-sm gap-y-2 border-b border-border-subtle py-3 sm:grid-cols-[4rem_1fr_auto]"
        >
          <span className="font-mono text-mono text-text-secondary tabular">{clock(m.at)}</span>
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-label text-text-primary">{m.label}</span>
            <span className="text-small text-text-secondary">
              For {lasted(m.durationS)}
              {m.snapshotDeleted ? " · Picture deleted" : ""}
            </span>
            {action ? <div className="pt-1">{action(m)}</div> : null}
          </div>
          {m.snapshotUrl ? (
            // Signed links to a private bucket, valid for an hour.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={m.snapshotUrl}
              alt={`Camera at ${clock(m.at)}: ${m.label.toLowerCase()}`}
              width={160}
              height={90}
              loading="lazy"
              className="aspect-video w-40 shrink-0 border border-border bg-surface object-cover"
            />
          ) : null}
        </li>
      ))}
    </ol>
  )
}

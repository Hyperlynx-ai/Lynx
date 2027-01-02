import type { RoadmapDoc } from "@lynx/shared/results"
import { Badge } from "@lynx/ui/components/badge"

import { Bullets, Entries, Entry, Section } from "@/components/cv/cv-view"

/** The 90 days after the results: where they stand, and what to do each week. */
export function RoadmapView({ doc }: { doc: RoadmapDoc }) {
  return (
    <dl className="border-t border-border">
      <Section label="Where you stand">
        <p className="max-w-prose text-body text-text-primary">{doc.standing}</p>
      </Section>
      <Section label="Jobs to apply for">
        <Entries>
          {doc.roles.map((role, i) => (
            <div key={i} className="flex max-w-prose flex-col items-start gap-2">
              <div className="flex flex-wrap items-center gap-x-gap-sm gap-y-2">
                <p className="text-label text-text-primary">{role.title}</p>
                {role.fit === "now" ? (
                  <Badge tone="accent">Fits now</Badge>
                ) : (
                  <Badge>A step up</Badge>
                )}
              </div>
              <p className="text-body text-text-secondary">{role.why}</p>
            </div>
          ))}
        </Entries>
      </Section>
      {doc.gaps.length ? (
        <Section label="What is missing">
          <Entries>
            {doc.gaps.map((gap, i) => (
              <Entry
                key={i}
                title={gap.gap}
                dates={`Week ${gap.week}`}
                meta={gap.action}
                bullets={[]}
              />
            ))}
          </Entries>
        </Section>
      ) : null}
      <Section label={doc.hours ? `Week by week, ${doc.hours} hours each` : "Week by week"}>
        <ol className="flex flex-col gap-gap-md">
          {doc.weeks.map((week) => (
            <li key={week.week} className="flex flex-col gap-1">
              <p className="text-label text-text-primary">
                Week {week.week}: {week.focus}
              </p>
              <Bullets items={week.tasks} />
            </li>
          ))}
        </ol>
      </Section>
      <Section label="Checkpoints">
        <Entries>
          {doc.checkpoints.map((point) => (
            <div key={point.week} className="flex max-w-prose flex-col gap-1">
              <p className="text-label text-text-primary">After week {point.week}</p>
              <p className="text-body text-text-primary">{point.good}</p>
              <p className="text-body text-text-secondary">If not: {point.otherwise}</p>
            </div>
          ))}
        </Entries>
      </Section>
    </dl>
  )
}

import type { LinkedinDoc } from "@lynx/shared/results"

import { Bullets, Entries, Section, Tags } from "@/components/cv/cv-view"

/** What to change on a LinkedIn profile, in the order the profile shows it. */
export function LinkedinView({ doc }: { doc: LinkedinDoc }) {
  const { first, add, remove } = doc.skills
  return (
    <dl className="border-t border-border">
      <Section label="Headline">
        <Change {...doc.headline} />
      </Section>
      <Section label="About">
        <Change {...doc.about} />
      </Section>
      {doc.jobs.length ? (
        <Section label="Experience">
          <Entries>
            {doc.jobs.map((job, i) => (
              <div key={i} className="flex flex-col gap-2">
                <p className="text-label text-text-primary">
                  {[job.title, job.company].filter(Boolean).join(" · ")}
                </p>
                <Change {...job} />
              </div>
            ))}
          </Entries>
        </Section>
      ) : null}
      <Section label="Skills">
        <div className="flex flex-col gap-gap-md">
          <Skills label="Show these first" items={first} />
          <Skills label="Add" items={add} />
          <Skills label="Remove" items={remove} />
        </div>
      </Section>
      {doc.fixes.length ? (
        <Section label="To put right">
          <Entries>
            {doc.fixes.map((fix, i) => (
              <div key={i} className="flex max-w-prose flex-col gap-1">
                <p className="text-small text-text-secondary">{fix.where}</p>
                <p className="text-body text-text-primary">{fix.change}</p>
                <p className="text-small text-text-secondary">{fix.why}</p>
              </div>
            ))}
          </Entries>
        </Section>
      ) : null}
      {doc.featured.length ? (
        <Section label="Featured">
          <Bullets items={doc.featured} />
        </Section>
      ) : null}
      {doc.posts.length ? (
        <Section label="Ideas for posts">
          <Entries>
            {doc.posts.map((post, i) => (
              <div key={i} className="flex max-w-prose flex-col gap-1">
                <p className="text-label text-text-primary">{post.idea}</p>
                <p className="text-body text-text-secondary">It could begin: {post.opening}</p>
              </div>
            ))}
          </Entries>
        </Section>
      ) : null}
    </dl>
  )
}

function Change(props: { now: string | null; suggested: string; why: string }) {
  return (
    <div className="flex max-w-prose flex-col gap-gap-sm [overflow-wrap:anywhere]">
      <p className="text-body whitespace-pre-line text-text-primary">{props.suggested}</p>
      {props.now ? (
        <details className="text-body text-text-secondary">
          <summary className="cursor-pointer text-small">What it says now</summary>
          <p className="mt-2 whitespace-pre-line">{props.now}</p>
        </details>
      ) : null}
      <p className="text-small text-text-secondary">{props.why}</p>
    </div>
  )
}

function Skills({ label, items }: { label: string; items: string[] }) {
  return items.length ? (
    <div className="flex flex-col gap-2">
      <p className="text-label text-text-secondary">{label}</p>
      <Tags items={items} />
    </div>
  ) : null
}

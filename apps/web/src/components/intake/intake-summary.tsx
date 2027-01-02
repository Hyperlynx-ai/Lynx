import { START_WITHIN, UAE_STATUSES, WEEKLY_HOURS, type IntakeAnswers } from "@lynx/shared/intake"

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`

/** The answers of a form, to read: for the customer who sent it and for the team. */
export function IntakeSummary({ answers }: { answers: IntakeAnswers }) {
  const { about, goals } = answers
  const search = [
    goals.applications !== null && plural(goals.applications, "application", "applications"),
    goals.replies !== null && plural(goals.replies, "reply", "replies"),
    goals.interviews !== null && plural(goals.interviews, "interview", "interviews"),
  ].filter(Boolean)

  return (
    <div className="flex flex-col gap-gap-md">
      <Part title="Person">
        <Row label="Name in passport" text={about.passportName} />
        <Row label="Nationality" text={about.nationality} />
        <Row label="WhatsApp" text={about.phone} />
        <Row label="Lives in" text={about.city} />
        <Row label="LinkedIn" text={about.linkedinUrl} />
        <Row
          label="Visa status in the UAE"
          text={about.uaeStatus && UAE_STATUSES[about.uaeStatus]}
        />
        <Row
          label="Experience"
          text={about.experienceYears !== null && plural(about.experienceYears, "year", "years")}
        />
        <Row
          label="Notice period"
          text={about.noticeDays !== null && plural(about.noticeDays, "day", "days")}
        />
        <Row label="Hours a week" text={about.weeklyHours && WEEKLY_HOURS[about.weeklyHours]} />
        <Row label="Pay aimed for" text={goals.targetPackage} />
        <Row label="Pay now" text={goals.currentPackage} />
        <Row label="Start" text={goals.startWithin && START_WITHIN[goals.startWithin]} />
        <Row label="Last three months" text={search.join(", ")} />
        <Row label="Also good to know" text={about.notes} />
      </Part>
      <Part title="Jobs wanted">
        {answers.targets.map((target, i) =>
          target.title.trim() ? (
            <Row
              key={i}
              label={`Job ${i + 1}${answers.mainTarget === i ? ", first choice" : ""}`}
              text={[target.title, target.company].filter((t) => t.trim()).join(", ")}
            >
              <Row.More text={target.fit} />
              <Row.More text={target.link} />
              {target.posting.trim() ? (
                <details className="mt-2">
                  <summary className="cursor-pointer text-body text-text-secondary hover:text-text-primary">
                    Text of the posting
                  </summary>
                  <Row.More text={target.posting} />
                </details>
              ) : null}
            </Row>
          ) : null
        )}
      </Part>
      {answers.jobs.length ? (
        <Part title="Experience">
          {answers.jobs.map((job) => (
            <Row
              key={job.key}
              label={[job.start, job.end].filter((t) => t.trim()).join(" to ") || "No dates"}
              text={[job.title, job.company, job.location].filter((t) => t.trim()).join(", ")}
            >
              <Row.More label="Responsible for" text={job.scope} />
              <Row.More label="People" text={job.team} />
              <Row.More label="Tools" text={job.tools} />
              <Row.More label="Result" text={job.results} />
            </Row>
          ))}
        </Part>
      ) : null}
      {answers.questions.length ? (
        <Part title="Lynx's questions">
          {answers.questions.map((q) => (
            <Row
              key={q.id}
              label={q.question}
              text={q.skipped ? "Doesn't apply" : q.answer || "Not answered yet"}
            />
          ))}
        </Part>
      ) : null}
    </div>
  )
}

function Part(props: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-gap-sm">
      <h3 className="text-heading text-text-primary">{props.title}</h3>
      <dl className="border-t border-border">{props.children}</dl>
    </section>
  )
}

/** One answer; nothing at all when it is empty. */
function Row(props: {
  label: string
  text: string | null | undefined | false
  children?: React.ReactNode
}) {
  if (!props.text || !props.text.trim()) return null
  return (
    <div className="grid gap-1 border-b border-border py-3 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-gap-md">
      <dt className="text-body [overflow-wrap:anywhere] text-text-secondary">{props.label}</dt>
      <dd className="max-w-[75ch] text-body [overflow-wrap:anywhere] whitespace-pre-line text-text-primary">
        {props.text}
        {props.children}
      </dd>
    </div>
  )
}
Row.More = function More(props: { label?: string; text: string }) {
  if (!props.text.trim()) return null
  return (
    <p className="mt-2 text-body text-text-primary">
      {props.label ? <span className="text-text-secondary">{props.label}: </span> : null}
      {props.text}
    </p>
  )
}

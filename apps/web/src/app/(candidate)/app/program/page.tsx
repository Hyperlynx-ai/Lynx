import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { INTAKE_STEPS, type IntakeStep } from "@lynx/shared/intake"
import { Button } from "@lynx/ui/components/button"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { Panel } from "@lynx/ui/components/panel"

import { AnswerQuestion } from "@/components/intake/answer-questions"
import { ContactChoice } from "@/components/intake/contact-choice"
import { IntakeSummary } from "@/components/intake/intake-summary"
import { StartForm } from "@/components/intake/start-form"
import { requireRole } from "@/lib/auth/require-role"
import { getCandidate } from "@/lib/candidate/api"
import { getMemberships } from "@/lib/customers/api"
import { getIntake, type Intake } from "@/lib/intake/api"
import { longDate } from "@/lib/intake/dates"

export const metadata: Metadata = { title: "Core Program" }

/** What a customer gets, in the order of ADR 0017. */
const RESULTS = [
  ["Three CVs", "One for each of the three job postings you choose."],
  ["Your LinkedIn document", "What to change in your profile, part by part, with ideas for posts."],
  ["Your 90-day plan", "Week by week, for the job you want most."],
]

export default async function ProgramPage() {
  await requireRole("candidate", "/app/program")
  const [programme] = await getMemberships()
  if (!programme) redirect("/app")
  const [data, intake] = await Promise.all([getCandidate(), getIntake(programme.id)])
  if (data && !data.candidate?.onboardedAt) redirect("/app/onboarding")

  return (
    <div className="flex flex-col gap-gap-lg">
      <Headline as="h1" size="title" title={programme.name} lede={lede(intake)} />
      {intake === undefined || !data ? (
        <Notice tone="error" title="Couldn't load your programme">
          The server didn&apos;t answer. Refresh the page in a moment.
        </Notice>
      ) : intake === null ? (
        <>
          <Results />
          <section aria-labelledby="start" className="flex flex-col gap-gap-md">
            <div>
              <h2 id="start" className="text-heading text-text-primary">
                Before you start
              </h2>
              <p className="mt-2 max-w-[62ch] text-body text-text-secondary">
                Have your CV, a PDF of your LinkedIn profile and three job postings from Dubai
                ready. The form is saved while you type, so you can stop and come back.
              </p>
            </div>
            <StartForm
              programme={programme.id}
              recruiters={{
                visible: data.candidate?.visibleToRecruiters ?? false,
                contact: data.candidate?.showContactToRecruiters ?? false,
              }}
            />
          </section>
        </>
      ) : (
        <>
          <Now programme={programme.id} intake={intake} />
          {intake.stage === "form" ? null : (
            <details className="border-y border-border py-gap-md">
              <summary className="cursor-pointer text-heading text-text-primary">
                What you sent us
              </summary>
              <div className="mt-gap-md">
                <IntakeSummary answers={intake.answers} />
              </div>
            </details>
          )}
          <Panel className="flex max-w-3xl flex-col gap-gap-md">
            <ContactChoice programme={programme.id} on={intake.mayContact} />
            <p className="text-body text-text-secondary">
              Who can see your profile is in{" "}
              <Link
                href="/app/settings"
                className="text-text-primary underline underline-offset-4 transition-colors duration-200 ease-standard hover:text-text-secondary"
              >
                Settings
              </Link>
              .
            </p>
          </Panel>
        </>
      )}
    </div>
  )
}

function lede(intake: Intake | null | undefined) {
  if (!intake) return "Fill in one form. 14 days after you send it, your results are on this page."
  if (intake.stage === "working") return "We have everything we need, and we're on it."
  if (intake.stage === "waiting") return "We need an answer from you before we can go on."
  return intake.submittedAt
    ? "Your form is open again. Change what you need to, and send it once more."
    : "Your form is open. Your 14 days start when you send it."
}

/** What happens now: one thing to do, or the date. */
function Now({ programme, intake }: { programme: string; intake: Intake }) {
  const open = intake.questions.filter((q) => !q.answeredAt)
  const answered = intake.questions.filter((q) => q.answeredAt)
  const date = intake.deliveryAt ? longDate(intake.deliveryAt) : null

  if (intake.stage === "form") {
    const steps = new Set(intake.missing.map((m) => m.step))
    return (
      <Panel className="flex max-w-3xl flex-col gap-gap-md">
        <div>
          <h2 className="text-heading text-text-primary">Your form</h2>
          <p className="mt-2 text-body text-text-secondary">
            {steps.size
              ? `Still open: ${[...steps].map((s: IntakeStep) => INTAKE_STEPS[s]).join(", ")}.`
              : "Everything is filled in. Check it and send it."}
          </p>
          {date ? (
            <p className="mt-2 text-body text-text-secondary">
              If you send it today, your results are ready on{" "}
              <span className="text-text-primary">{date}</span>.
            </p>
          ) : null}
        </div>
        <Button asChild className="self-start">
          <Link href={`/app/program/form?step=${[...steps][0] ?? "send"}`}>Continue the form</Link>
        </Button>
      </Panel>
    )
  }
  return (
    <div className="flex flex-col gap-gap-lg">
      {open.length ? (
        <section aria-labelledby="questions" className="flex max-w-3xl flex-col gap-gap-md">
          <h2 id="questions" className="text-heading text-text-primary">
            {open.length === 1 ? "Our question" : "Our questions"}
          </h2>
          {open.map((q) => (
            <AnswerQuestion key={q.id} programme={programme} question={q} />
          ))}
        </section>
      ) : null}
      <section aria-labelledby="delivery" className="flex flex-col gap-gap-md">
        <div>
          <h2 id="delivery" className="text-body text-text-secondary">
            {open.length ? "Your results, if you answer today" : "Your results are ready on"}
          </h2>
          <p className="mt-1 text-title text-text-primary">{date}</p>
          {open.length ? (
            <p className="mt-2 max-w-[62ch] text-body text-text-secondary">
              The date moves by one day for each day we wait for your answer.
            </p>
          ) : null}
        </div>
        <Results />
      </section>
      {answered.length ? (
        <section aria-labelledby="answered" className="flex flex-col gap-gap-sm">
          <h2 id="answered" className="text-heading text-text-primary">
            What you told us since
          </h2>
          <dl className="border-t border-border">
            {answered.map((q) => (
              <div key={q.id} className="border-b border-border py-4">
                <dt className="max-w-[75ch] text-body [overflow-wrap:anywhere] whitespace-pre-line text-text-secondary">
                  {q.question}
                </dt>
                <dd className="mt-1 max-w-[75ch] text-body [overflow-wrap:anywhere] whitespace-pre-line text-text-primary">
                  {q.answer}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </div>
  )
}

function Results() {
  return (
    <dl className="border-t border-border">
      {RESULTS.map(([name, text]) => (
        <div
          key={name}
          className="grid gap-1 border-b border-border py-4 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-gap-md"
        >
          <dt className="text-label text-text-primary">{name}</dt>
          <dd className="text-body text-text-secondary">{text}</dd>
        </div>
      ))}
    </dl>
  )
}

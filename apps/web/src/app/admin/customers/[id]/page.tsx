import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { Button } from "@lynx/ui/components/button"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"

import {
  AskCustomer,
  ReopenIntake,
  TakeQuestionBack,
} from "@/components/admin/customers/intake-controls"
import { IntakeBadge, isLate } from "@/components/admin/customers/stage"
import { ResultList } from "@/components/admin/customers/results"
import { CvView } from "@/components/cv/cv-view"
import { IntakeSummary } from "@/components/intake/intake-summary"
import { load } from "@/lib/customers/api"
import type { CustomerIntake } from "@/lib/intake/api"
import { shortDate } from "@/lib/intake/dates"
import type { Result } from "@/lib/results/api"

export const metadata: Metadata = { title: "Admin · Customer" }

/** One customer: where they stand, what they told us, and the team's questions. */
export default async function AdminCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const [{ data, status }, drafts] = await Promise.all([
    load<CustomerIntake>(`/admin/customers/${id}/intake`),
    load<{ results: Result[] }>(`/admin/customers/${id}/results`),
  ])
  if (status === 404) notFound()
  const customer = data?.customer
  const intake = data?.intake

  return (
    <div className="flex flex-col gap-gap-lg">
      <div className="flex flex-col gap-gap-md">
        <Link
          href="/admin/customers"
          className="self-start text-label text-text-secondary transition-colors duration-200 ease-standard hover:text-text-primary"
        >
          ← Customers
        </Link>
        <Headline
          as="h1"
          size="title"
          title={
            <span className="[overflow-wrap:anywhere]">
              {customer ? (customer.name ?? customer.email ?? "Details deleted") : "Customer"}
            </span>
          }
          lede={
            customer ? (
              <span className="[overflow-wrap:anywhere]">
                {[customer.name ? customer.email : null, customer.phone]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            ) : undefined
          }
        />
      </div>
      {!data ? (
        <Notice tone="error" title="Couldn't load this customer">
          The API didn&apos;t answer (HTTP {status}). Try again in a moment.
        </Notice>
      ) : !intake ? (
        <Notice title="No form yet">
          {customer?.joinedAt
            ? "They have opened their place but haven't started the form."
            : "They haven't opened their personal link yet."}
        </Notice>
      ) : (
        <>
          <dl className="grid gap-gap-md sm:grid-cols-2 lg:grid-cols-4">
            <Fact label="Stage">
              <IntakeBadge stage={intake.stage} late={isLate(intake)} />
            </Fact>
            <Fact label="Form sent">
              {intake.submittedAt ? shortDate(intake.submittedAt) : "Not yet"}
            </Fact>
            <Fact
              label={
                intake.stage === "working" || !intake.deliveryAt
                  ? "Results due"
                  : "Results due, if they answer today"
              }
            >
              {intake.deliveryAt ? shortDate(intake.deliveryAt) : "14 days after the form"}
            </Fact>
            <Fact label="Other services">
              {intake.mayContact ? "May be contacted" : "Don't contact"}
            </Fact>
          </dl>

          {intake.stage === "form" ? (
            <Notice title="Still being filled in">
              {intake.missing.length
                ? `Missing: ${intake.missing.map((m) => m.text).join("; ")}.`
                : "Everything is there; they only have to send it."}
            </Notice>
          ) : (
            <>
              <section aria-labelledby="results" className="flex flex-col gap-gap-md">
                <h2 id="results" className="text-title text-text-primary">
                  Results
                </h2>
                {drafts.data ? (
                  <ResultList customer={id} results={drafts.data.results} />
                ) : (
                  <Notice tone="error" title="Couldn't load the results">
                    The API didn&apos;t answer (HTTP {drafts.status}). Try again in a moment.
                  </Notice>
                )}
              </section>
              <section aria-labelledby="questions" className="flex flex-col gap-gap-md">
                <h2 id="questions" className="text-title text-text-primary">
                  Questions
                </h2>
                {intake.questions.length ? (
                  <ul className="border-t border-border">
                    {intake.questions.map((q) => (
                      <li
                        key={q.id}
                        className="flex flex-col gap-2 border-b border-border py-4 md:flex-row md:justify-between md:gap-gap-md"
                      >
                        <div className="flex max-w-[75ch] min-w-0 flex-col gap-1 [overflow-wrap:anywhere] whitespace-pre-line">
                          <p className="text-body text-text-secondary">{q.question}</p>
                          <p className="text-body text-text-primary">
                            {q.answer ?? `Waiting since ${shortDate(q.askedAt)}`}
                          </p>
                        </div>
                        {q.answeredAt ? null : <TakeQuestionBack customer={id} question={q.id} />}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <AskCustomer customer={id} />
                <ReopenIntake customer={id} />
              </section>
            </>
          )}

          <section aria-labelledby="answers" className="flex flex-col gap-gap-md">
            <h2 id="answers" className="text-title text-text-primary">
              The form
            </h2>
            <IntakeSummary answers={intake.answers} />
          </section>

          <section aria-labelledby="documents" className="flex flex-col gap-gap-md">
            <div className="flex flex-wrap items-center justify-between gap-gap-sm">
              <h2 id="documents" className="text-title text-text-primary">
                Documents
              </h2>
              {data.linkedinUrl ? (
                <Button asChild variant="heroSecondary">
                  <a href={data.linkedinUrl} target="_blank" rel="noreferrer">
                    Open the LinkedIn PDF
                  </a>
                </Button>
              ) : null}
            </div>
            {data.cv ? (
              <details className="border-y border-border py-gap-md">
                <summary className="cursor-pointer text-heading text-text-primary">
                  {intake.submittedAt ? "CV, as it was sent" : "CV, as it is now"}
                </summary>
                <div className="mt-gap-md">
                  <CvView cv={data.cv} />
                </div>
              </details>
            ) : (
              <p className="text-body text-text-secondary">No CV yet.</p>
            )}
          </section>
        </>
      )}
    </div>
  )
}

const Fact = (props: { label: string; children: React.ReactNode }) => (
  <div className="flex flex-col items-start gap-2">
    <dt className="text-small text-text-secondary">{props.label}</dt>
    <dd className="text-body text-text-primary">{props.children}</dd>
  </div>
)

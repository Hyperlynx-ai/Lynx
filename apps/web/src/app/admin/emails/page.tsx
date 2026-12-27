import type { Metadata } from "next"
import Link from "next/link"

import { EMAIL_KIND_LABELS, EMAIL_REASONS, EmailKind, type EmailStatus } from "@lynx/shared/emails"
import type { paths } from "@lynx/types/api"
import { Badge } from "@lynx/ui/components/badge"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { EmptyState } from "@lynx/ui/components/states"
import { cn } from "@lynx/ui/lib/utils"

import { NewsletterNote } from "@/components/admin/newsletter-note"
import { TestEmail } from "@/components/admin/test-email"
import { EmailPanel } from "@/components/emails/email-panel"
import { apiFetchAsUser } from "@/lib/api/server"

export const metadata: Metadata = { title: "Admin · Emails" }

type Json<P extends keyof paths> = paths[P] extends {
  get: { responses: { 200: { content: { "application/json": infer T } } } }
}
  ? T
  : never
type EmailsResponse = Json<"/admin/emails">
type Preview = Json<"/admin/emails/preview/{kind}">

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const STATUS: Record<EmailStatus, { label: string; tone: "accent" | "neutral" | "error" }> = {
  queued: { label: "Waiting", tone: "neutral" },
  sending: { label: "Sending", tone: "neutral" },
  sent: { label: "Sent", tone: "accent" },
  skipped: { label: "Not sent", tone: "neutral" },
  failed: { label: "Failed", tone: "error" },
}

const when = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
})

const issueDay = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
})

/** "no_answer" → our words; other codes are Resend's own. */
const reasonText = (code: string) => EMAIL_REASONS[code] ?? `Resend: ${code.replaceAll("_", " ")}`

/** Whether emails go out, what each one looks like, and what was sent (chunk 8.1). */
export default async function AdminEmailsPage({ searchParams }: Props) {
  const params = await searchParams
  const chosen = EmailKind.safeParse(params.preview)
  const kind: EmailKind = chosen.success ? chosen.data : "application_status"
  const [res, previewRes] = await Promise.all([
    apiFetchAsUser("/admin/emails"),
    apiFetchAsUser(`/admin/emails/preview/${kind}`),
  ])
  const data = res.ok ? ((await res.json()) as EmailsResponse) : null
  const preview = previewRes.ok ? ((await previewRes.json()) as Preview) : null

  return (
    <div className="flex flex-col gap-gap-lg">
      <div className="flex flex-col gap-gap-md">
        <Headline
          as="h1"
          size="title"
          title="Emails"
          lede="What Hyperlynx sends, how each email looks, and what went out."
        />
        {!data ? (
          <Notice tone="error" title="Couldn't load emails">
            The API didn&apos;t answer (HTTP {res.status}). Try again in a moment.
          </Notice>
        ) : !data.sending ? (
          <Notice title="Emails aren't switched on here">
            Nothing is sent until the Resend key is set in the API. Events wait for up to 3 days.
          </Notice>
        ) : (
          <SendingFacts sending={data.sending} />
        )}
      </div>

      {data ? (
        <section className="flex flex-col gap-gap-md" aria-labelledby="preview-heading">
          <h2 id="preview-heading" className="text-heading text-text-primary">
            How they look
          </h2>
          <div className="grid grid-cols-1 gap-gap-md lg:grid-cols-[16rem_minmax(0,1fr)]">
            <nav aria-label="Emails" className="self-start">
              <ul className="flex gap-x-6 overflow-x-auto border-b border-border lg:flex-col lg:border-t lg:border-b-0">
                {data.templates.map((k) => (
                  <li key={k} className="shrink-0 lg:border-b lg:border-border-subtle">
                    <Link
                      href={`/admin/emails?preview=${k}`}
                      scroll={false}
                      aria-current={k === kind ? "page" : undefined}
                      className={cn(
                        "flex min-h-11 items-center text-label transition-colors duration-200 ease-standard",
                        k === kind
                          ? "text-text-primary"
                          : "text-text-secondary hover:text-text-primary"
                      )}
                    >
                      {EMAIL_KIND_LABELS[k]}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            {preview ? (
              <div className="flex min-w-0 flex-col gap-gap-sm">
                <p className="text-body [overflow-wrap:anywhere] text-text-secondary">
                  Subject: <span className="text-text-primary">{preview.subject}</span>
                </p>
                {/* Sandboxed: no scripts, no links out, as in a mail app's reading pane. */}
                <iframe
                  title={`Preview: ${EMAIL_KIND_LABELS[kind]}`}
                  sandbox=""
                  srcDoc={preview.html}
                  className="h-[560px] w-full border border-border bg-text-primary"
                />
                {data.sending ? <TestEmail key={kind} kind={kind} /> : null}
              </div>
            ) : (
              <Notice tone="error">The preview didn&apos;t load. Try again in a moment.</Notice>
            )}
          </div>
        </section>
      ) : null}

      {data ? (
        <section className="flex max-w-3xl flex-col gap-gap-md" aria-labelledby="note-heading">
          <div>
            <h2 id="note-heading" className="text-heading text-text-primary">
              Note in the next newsletter
            </h2>
            <p className="mt-1 text-body text-text-secondary">
              Lynx writes each candidate&apos;s issue on Monday night. Your note goes at the end of
              every one, on {issueDay.format(new Date(data.newsletter.issue))}. You can change it
              until 09:00 in India that day.
            </p>
          </div>
          <NewsletterNote
            key={data.newsletter.issue}
            issue={data.newsletter.issue}
            note={data.newsletter.note ?? ""}
          />
        </section>
      ) : null}

      {data ? (
        <section className="flex flex-col gap-gap-md" aria-labelledby="log-heading">
          <div>
            <h2 id="log-heading" className="text-heading text-text-primary">
              Latest emails
            </h2>
            <p className="mt-1 text-body text-text-secondary">
              The last 100, kept for 180 days without addresses. Times are in India time.
            </p>
          </div>
          {data.log.length ? (
            <EmailLog log={data.log} />
          ) : (
            <EmptyState
              title="No emails yet."
              description="They appear here when something happens that we email about."
            />
          )}
        </section>
      ) : null}

      <div className="max-w-3xl">
        <EmailPanel />
      </div>
    </div>
  )
}

function SendingFacts({ sending }: { sending: NonNullable<EmailsResponse["sending"]> }) {
  const facts = [
    { label: "Login and event emails come from", value: sending.from.support },
    { label: "Job alerts and the newsletter come from", value: sending.from.updates },
    {
      label: "Today",
      value: `${sending.usedToday} of ${sending.dailyLimit}`,
      data: true,
    },
    {
      label: "Who gets them",
      value:
        sending.onlyTo === null
          ? "Everyone with a confirmed address"
          : sending.onlyTo === 0
            ? "Nobody: no allowed addresses are set here"
            : `Only ${sending.onlyTo} allowed ${sending.onlyTo === 1 ? "address" : "addresses"}`,
    },
    {
      label: "Postal address",
      value: sending.postalAddress ? "Set" : "Missing: job alerts and the newsletter need it",
    },
  ]
  return (
    <dl className="grid border-y border-border md:grid-cols-2">
      {facts.map(({ label, value, data }) => (
        <div key={label} className="flex min-w-0 flex-col gap-1 py-4 md:pr-gap-md">
          <dt className="text-small text-text-secondary">{label}</dt>
          <dd
            className={cn(
              "[overflow-wrap:anywhere] text-text-primary",
              data ? "font-mono text-mono tabular" : "text-body"
            )}
          >
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function EmailLog({ log }: { log: EmailsResponse["log"] }) {
  return (
    <div className="overflow-x-auto border border-border">
      <table className="w-full min-w-[640px] border-collapse text-left">
        <thead>
          <tr className="border-b border-border">
            {["Email", "Status", "Why", "When"].map((h) => (
              <th
                key={h}
                scope="col"
                className="px-4 py-3 text-small font-medium text-text-secondary"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {log.map((entry) => (
            <tr key={entry.id} className="border-b border-border-subtle align-top last:border-b-0">
              <td className="px-4 py-3 text-label text-text-primary">
                {EMAIL_KIND_LABELS[entry.kind]}
              </td>
              <td className="px-4 py-3">
                <Badge tone={STATUS[entry.status].tone}>{STATUS[entry.status].label}</Badge>
              </td>
              <td className="max-w-sm px-4 py-3 text-small text-text-secondary">
                {entry.reason ? reasonText(entry.reason) : ""}
              </td>
              <td className="px-4 py-3 font-mono text-mono whitespace-nowrap text-text-secondary">
                {when.format(new Date(entry.sentAt ?? entry.createdAt))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

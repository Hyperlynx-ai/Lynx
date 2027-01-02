import type { Metadata } from "next"

import { ROW_PROBLEMS, type RowProblem } from "@lynx/shared/customers"
import { Badge } from "@lynx/ui/components/badge"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"

import { AddList } from "@/components/admin/customers/add-list"
import { DismissRow, SheetControls } from "@/components/admin/customers/list-controls"
import { CustomerTabs } from "@/components/admin/customers/tabs"
import { load, type AttentionItem, type Lists, type Sources } from "@/lib/customers/api"
import { customerError } from "@/lib/customers/errors"

export const metadata: Metadata = { title: "Admin · Partner lists" }

const timeFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
})

const KINDS: Record<
  AttentionItem["kind"],
  { label: string; tone: "error" | "warning" | "neutral" }
> = {
  problem: { label: "Not added", tone: "error" },
  duplicate: { label: "Already a customer", tone: "neutral" },
  missing: { label: "Gone from the sheet", tone: "warning" },
  note: { label: "Added, please check", tone: "warning" },
}

/** What happened to a row, and what to do about it. */
function explain(row: AttentionItem): string {
  const problems = row.problems.map((p) => `${ROW_PROBLEMS[p as RowProblem] ?? p}.`).join(" ")
  switch (row.kind) {
    case "duplicate":
      return `Same person or payment as ${row.sameAs ?? "another customer"}. If they paid twice, tell the partner.`
    case "missing":
      return "The customer keeps their place. If the partner gave the money back, cancel it on the customers page."
    case "problem":
      return `${problems} Ask the partner to correct it in the list.`
    default:
      return problems
  }
}

export default async function AdminCustomerListsPage() {
  const [found, origin] = await Promise.all([
    load<Lists>("/admin/customers/lists"),
    load<Sources>("/admin/customers/sources"),
  ])
  const data = found.data
  const nameOf = new Map(origin.data?.sources.map((s) => [s.id, s.name]))
  const programmeOf = new Map(origin.data?.programmes.map((p) => [p.id, p.name]))
  const listOf = new Map(data?.lists.map((l) => [l.id, l]))

  return (
    <div className="flex flex-col gap-gap-md">
      <Headline
        as="h1"
        size="title"
        title="Partner lists"
        lede="Partner companies sell our programmes and send us their customers in a list. Each person in it gets a place and a personal link."
      />
      <CustomerTabs current="/admin/customers/lists" />
      {!data || !origin.data ? (
        <Notice tone="error" title="Couldn't load the lists">
          The API didn&apos;t answer (HTTP {data ? origin.status : found.status}). Try again in a
          moment.
        </Notice>
      ) : (
        <>
          {data.attention.length > 0 ? (
            <section aria-labelledby="attention-heading" className="flex flex-col gap-gap-sm">
              <h2 id="attention-heading" className="text-heading text-text-primary">
                Rows to check{" "}
                <span className="font-mono text-mono text-text-secondary tabular">
                  {data.attentionTotal.toLocaleString("en")}
                </span>
              </h2>
              <div className="relative overflow-x-auto border border-border">
                <table className="w-full min-w-[820px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-border">
                      {["Row", "What it says", "What happened", ""].map((heading) => (
                        <th
                          key={heading || "action"}
                          scope="col"
                          className="px-4 py-3 text-small font-normal text-text-secondary"
                        >
                          {heading || <span className="sr-only">Hide</span>}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.attention.map((row) => (
                      <tr
                        key={`${row.listId}/${row.key}`}
                        className="border-b border-border-subtle align-top last:border-b-0"
                      >
                        <td className="px-4 py-3">
                          <p className="text-body whitespace-nowrap text-text-primary">
                            Line <span className="tabular">{row.line}</span>
                          </p>
                          <p className="text-small text-text-secondary">
                            {nameOf.get(listOf.get(row.listId)?.sourceId ?? "")}
                          </p>
                        </td>
                        <td className="max-w-72 min-w-52 px-4 py-3">
                          <p className="text-body [overflow-wrap:anywhere] text-text-primary">
                            {row.name ?? row.email ?? "No name"}
                          </p>
                          {[row.name ? row.email : null, row.phone, row.paymentRef]
                            .filter(Boolean)
                            .map((detail) => (
                              <p
                                key={detail}
                                className="text-small [overflow-wrap:anywhere] text-text-secondary"
                              >
                                {detail}
                              </p>
                            ))}
                        </td>
                        <td className="max-w-96 px-4 py-3">
                          <div className="flex flex-col items-start gap-2">
                            <Badge tone={KINDS[row.kind].tone}>{KINDS[row.kind].label}</Badge>
                            <p className="text-small text-text-secondary">{explain(row)}</p>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <DismissRow listId={row.listId} rowKey={row.key} line={row.line} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.attentionTotal > data.attention.length ? (
                <p className="text-small text-text-secondary">
                  The first {data.attention.length} are shown. Hide some to see the next ones.
                </p>
              ) : null}
            </section>
          ) : null}

          {data.lists.length > 0 ? (
            <section aria-labelledby="lists-heading" className="flex flex-col gap-gap-sm">
              <h2 id="lists-heading" className="text-heading text-text-primary">
                Lists
              </h2>
              <ul className="border-y border-border">
                {data.lists.map((list) => (
                  <li
                    key={list.id}
                    className="flex flex-col gap-3 border-b border-border-subtle py-4 last:border-b-0"
                  >
                    <div className="flex flex-col gap-1">
                      <p className="flex flex-wrap items-center gap-2 text-label text-text-primary">
                        {list.url ? (
                          <a
                            href={list.url}
                            target="_blank"
                            rel="noreferrer"
                            className="[overflow-wrap:anywhere] underline-offset-4 hover:underline"
                          >
                            {list.name}
                          </a>
                        ) : (
                          <span>{list.name}</span>
                        )}
                        {list.lastError ? (
                          <Badge tone="error" dot>
                            Not read
                          </Badge>
                        ) : null}
                      </p>
                      <p className="text-small text-text-secondary">
                        {nameOf.get(list.sourceId)} · {programmeOf.get(list.programmeId)}
                        {list.lastReadAt ? (
                          <>
                            {" · "}
                            {list.kind === "google_sheet" ? "last read" : "last file"}{" "}
                            <span className="font-mono text-mono tabular">
                              {timeFormat.format(new Date(list.lastReadAt))}
                            </span>{" "}
                            (India)
                          </>
                        ) : null}
                      </p>
                      {list.lastError ? (
                        <p className="text-small text-error">{customerError(list.lastError)}</p>
                      ) : null}
                    </div>
                    {list.kind === "google_sheet" ? (
                      <SheetControls id={list.id} name={list.name} isActive={list.isActive} />
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <AddList {...origin.data} sheetsAccount={data.sheetsAccount} />
        </>
      )}
    </div>
  )
}

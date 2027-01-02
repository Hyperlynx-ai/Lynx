import type { Metadata } from "next"
import Link from "next/link"

import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"

import { AddSource, SourceSwitch } from "@/components/admin/customers/sources"
import { CustomerTabs } from "@/components/admin/customers/tabs"
import { CopyButton } from "@/components/copy-button"
import { load, type Source, type Sources } from "@/lib/customers/api"

export const metadata: Metadata = { title: "Admin · Customer sources" }

type Column = { heading: string; value: (source: Source) => number }

function SourceTable(props: { title: string; note: string; sources: Source[]; columns: Column[] }) {
  const id = props.title.toLowerCase().replaceAll(" ", "-")
  return (
    <section aria-labelledby={id} className="flex flex-col gap-gap-sm">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-heading text-text-primary">
          {props.title}
        </h2>
        <p className="max-w-3xl text-body text-text-secondary">{props.note}</p>
      </div>
      {props.sources.length ? (
        <div className="overflow-x-auto border border-border">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead>
              <tr className="border-b border-border text-small text-text-secondary">
                <th scope="col" className="px-4 py-3 font-normal">
                  Name
                </th>
                {props.columns.map((c) => (
                  <th key={c.heading} scope="col" className="px-4 py-3 text-right font-normal">
                    {c.heading}
                  </th>
                ))}
                <th scope="col" className="px-4 py-3 font-normal">
                  In use
                </th>
              </tr>
            </thead>
            <tbody>
              {props.sources.map((s) => (
                <tr key={s.id} className="border-b border-border-subtle last:border-b-0">
                  <td className="px-4 py-3">
                    <Link
                      href={`/admin/customers?source=${s.id}`}
                      className="text-body [overflow-wrap:anywhere] text-text-primary underline-offset-4 hover:underline"
                    >
                      {s.name}
                    </Link>
                    {s.link ? (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <code className="font-mono text-mono [overflow-wrap:anywhere] text-text-secondary">
                          {s.link.replace(/^https?:\/\//, "")}
                        </code>
                        <CopyButton text={s.link} label="Copy" name={`Copy the ${s.name} link`} />
                      </div>
                    ) : null}
                  </td>
                  {props.columns.map((c) => (
                    <td
                      key={c.heading}
                      className="px-4 py-3 text-right text-body text-text-primary tabular"
                    >
                      {c.value(s).toLocaleString("en")}
                    </td>
                  ))}
                  <td className="px-4 py-3">
                    <SourceSwitch id={s.id} name={s.name} isActive={s.isActive} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  )
}

const customers: Column[] = [
  { heading: "Not joined yet", value: (s) => s.customers.open },
  { heading: "Joined", value: (s) => s.customers.joined },
  { heading: "Cancelled", value: (s) => s.customers.cancelled },
]

export default async function AdminCustomerSourcesPage() {
  const { data, status } = await load<Sources>("/admin/customers/sources")
  return (
    <div className="flex flex-col gap-gap-md">
      <Headline
        as="h1"
        size="title"
        title="Customer sources"
        lede="Each customer has exactly one source, kept for good: a partner company or one of our own channels."
      />
      <CustomerTabs current="/admin/customers/sources" />
      {!data ? (
        <Notice tone="error" title="Couldn't load the sources">
          The API didn&apos;t answer (HTTP {status}). Try again in a moment.
        </Notice>
      ) : (
        <>
          <SourceTable
            title="Partner companies"
            note={
              data.sources.some((s) => s.kind === "partner")
                ? "They sell a programme, take the payment and send us a list."
                : "None yet. Add the first one below, then its list."
            }
            sources={data.sources.filter((s) => s.kind === "partner")}
            columns={customers}
          />
          <SourceTable
            title="Our channels"
            note="Use a channel's own short link in its posts and profile. We count the visits and remember the first channel of everyone who then makes an account."
            sources={data.sources.filter((s) => s.kind === "channel")}
            columns={[
              { heading: "Visits", value: (s) => s.visits },
              { heading: "Accounts", value: (s) => s.accounts },
              ...customers.slice(0, 2),
            ]}
          />
          <AddSource />
        </>
      )}
    </div>
  )
}

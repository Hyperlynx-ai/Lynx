import type { Metadata } from "next"
import Link from "next/link"

import { CUSTOMER_STATUSES, CustomerStatus } from "@lynx/shared/customers"
import { Badge } from "@lynx/ui/components/badge"
import { Button } from "@lynx/ui/components/button"
import { Field } from "@lynx/ui/components/field"
import { Headline } from "@lynx/ui/components/headline"
import { Input } from "@lynx/ui/components/input"
import { Notice } from "@lynx/ui/components/notice"
import { Select } from "@lynx/ui/components/select"
import { EmptyState } from "@lynx/ui/components/states"

import { AddCustomer } from "@/components/admin/customers/add-customer"
import { CustomerActions } from "@/components/admin/customers/customer-actions"
import { DownloadLinks } from "@/components/admin/customers/download-links"
import { IntakeBadge, isLate } from "@/components/admin/customers/stage"
import { CustomerTabs } from "@/components/admin/customers/tabs"
import { load, type Customer, type CustomersPage, type Sources } from "@/lib/customers/api"

export const metadata: Metadata = { title: "Admin · Customers" }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
})
const date = (iso: string) => dateFormat.format(new Date(iso))

function Stage({ customer }: { customer: Customer }) {
  if (customer.status === "joined") {
    return (
      <>
        <IntakeBadge stage={customer.intake?.stage ?? null} late={isLate(customer.intake)} />
        {customer.intake?.deliveryAt ? (
          <span className="text-small whitespace-nowrap text-text-secondary">
            Due <When iso={customer.intake.deliveryAt} />
          </span>
        ) : customer.joinedAt ? (
          <span className="text-small whitespace-nowrap text-text-secondary">
            Joined <When iso={customer.joinedAt} />
          </span>
        ) : null}
      </>
    )
  }
  if (customer.status === "cancelled") return <Badge>Cancelled</Badge>
  return customer.linkSharedAt ? (
    <>
      <Badge>Link copied</Badge>
      <When iso={customer.linkSharedAt} />
    </>
  ) : (
    <Badge tone="warning" dot>
      No link yet
    </Badge>
  )
}

const When = ({ iso }: { iso: string }) => (
  <span className="font-mono text-mono whitespace-nowrap text-text-secondary tabular">
    {date(iso)}
  </span>
)

export default async function AdminCustomersPage({ searchParams }: Props) {
  const params = await searchParams
  const one = (key: string) => (typeof params[key] === "string" ? params[key].trim() : "")
  const status = CustomerStatus.safeParse(one("status")).data
  const source = /^[0-9a-f-]{36}$/.test(one("source")) ? one("source") : ""
  const q = one("q").slice(0, 100)
  const page = Math.max(1, Number.parseInt(one("page"), 10) || 1)
  const query = (change: Record<string, string> = {}) => {
    const all = { q, status: status ?? "", source, page: page > 1 ? String(page) : "", ...change }
    const text = new URLSearchParams(Object.entries(all).filter(([, v]) => v)).toString()
    return text ? `?${text}` : ""
  }

  const [found, origin] = await Promise.all([
    load<CustomersPage>(`/admin/customers${query()}`),
    load<Sources>("/admin/customers/sources"),
  ])
  const data = found.data
  const sources = origin.data?.sources ?? []
  const nameOf = new Map(sources.map((s) => [s.id, s.name]))
  const filtered = Boolean(q || status || source)
  const everyone = data ? data.counts.open + data.counts.joined + data.counts.cancelled : 0
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <div className="flex flex-col gap-gap-md">
      <Headline
        as="h1"
        size="title"
        title="Customers"
        lede="Everyone with a place in an Academy programme, where they came from, and the personal link that opens it."
      />
      <CustomerTabs current="/admin/customers" />
      {!data || !origin.data ? (
        <Notice tone="error" title="Couldn't load the customers">
          The API didn&apos;t answer (HTTP {data ? origin.status : found.status}). Try again in a
          moment.
        </Notice>
      ) : (
        <>
          {!data.linksReady ? (
            <Notice title="Personal links aren't set up yet">
              Customers can be added, but they have no link until EMAIL_LINK_SECRET is set for the
              API.
            </Notice>
          ) : data.counts.open > 0 ? (
            <DownloadLinks />
          ) : null}
          <AddCustomer {...origin.data} />
          {everyone > 0 ? (
            <form
              method="get"
              className="grid gap-gap-sm md:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end"
            >
              <Field htmlFor="filter-q" label="Search">
                <Input
                  id="filter-q"
                  name="q"
                  type="search"
                  defaultValue={q}
                  placeholder="Name, email, phone or payment number"
                />
              </Field>
              <Field htmlFor="filter-status" label="Stage">
                <Select id="filter-status" name="status" defaultValue={status ?? ""}>
                  <option value="">All stages ({everyone.toLocaleString("en")})</option>
                  {CustomerStatus.options.map((s) => (
                    <option key={s} value={s}>
                      {CUSTOMER_STATUSES[s]} ({data.counts[s].toLocaleString("en")})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field htmlFor="filter-source" label="Source">
                <Select id="filter-source" name="source" defaultValue={source}>
                  <option value="">All sources</option>
                  {sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button type="submit" variant="heroSecondary">
                Show
              </Button>
            </form>
          ) : null}
          {filtered ? (
            <p className="flex flex-wrap gap-4 text-body text-text-secondary">
              {data.total.toLocaleString("en")} {data.total === 1 ? "customer" : "customers"} found
              <Link
                href="/admin/customers"
                className="text-text-primary underline-offset-4 hover:underline"
              >
                Clear filters
              </Link>
            </p>
          ) : null}
          {data.customers.length === 0 ? (
            <EmptyState
              title={filtered || everyone ? "No customers here." : "No customers yet."}
              description={
                filtered || everyone
                  ? "Change the filters to see others."
                  : "Add a partner's Google Sheet or file, and its customers appear here."
              }
              action={
                everyone ? undefined : (
                  <Button asChild variant="heroSecondary">
                    <Link href="/admin/customers/lists">Add a list</Link>
                  </Button>
                )
              }
            />
          ) : (
            <div className="overflow-x-auto border border-border">
              <table className="w-full min-w-[820px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-border">
                    {["Customer", "Source", "Stage", "Added", "Personal link"].map((heading) => (
                      <th
                        key={heading}
                        scope="col"
                        className="px-4 py-3 text-small font-normal text-text-secondary"
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.customers.map((c) => (
                    <tr
                      key={c.id}
                      className="border-b border-border-subtle align-top last:border-b-0"
                    >
                      <td className="max-w-80 min-w-56 px-4 py-3">
                        <p className="text-body [overflow-wrap:anywhere] text-text-primary">
                          <Link
                            href={`/admin/customers/${c.id}`}
                            className="underline-offset-4 hover:underline"
                          >
                            {c.name ?? c.email ?? "Details deleted"}
                          </Link>
                        </p>
                        {[c.name ? c.email : null, c.phone, c.note]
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
                      <td className="px-4 py-3 text-body text-text-primary">
                        {nameOf.get(c.sourceId) ?? "Unknown"}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <Stage customer={c} />
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <When iso={c.addedAt} />
                      </td>
                      <td className="px-4 py-3">
                        <CustomerActions customer={c} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pages > 1 ? (
            <nav aria-label="Pages" className="flex items-center gap-6 text-label">
              {page > 1 ? (
                <Link href={`/admin/customers${query({ page: String(page - 1) })}`}>
                  ← Previous
                </Link>
              ) : null}
              <span className="text-small text-text-secondary tabular">
                page {page} of {pages}
              </span>
              {page < pages ? (
                <Link href={`/admin/customers${query({ page: String(page + 1) })}`}>Next →</Link>
              ) : null}
            </nav>
          ) : null}
        </>
      )}
    </div>
  )
}

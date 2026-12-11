import type { Metadata } from "next"
import Link from "next/link"

import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { EmptyState } from "@lynx/ui/components/states"

import { NewShortlistForm } from "@/components/recruiter/shortlist-controls"
import { requireCompany } from "@/lib/recruiter/api"
import { getShortlists } from "@/lib/recruiter/profiles"

export const metadata: Metadata = { title: "Shortlists" }

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
})

/**
 * The company's shortlists (6.3): shared by its recruiters, named lists of
 * candidates from search. A table of name, people and last change, and a form
 * to start a new one.
 */
export default async function ShortlistsPage() {
  const me = await requireCompany()
  const approved = me?.company?.status === "approved"
  const { shortlists } = approved ? await getShortlists() : { shortlists: null }

  return (
    <div className="flex max-w-4xl flex-col gap-gap-md">
      <Headline
        as="h1"
        size="title"
        title="Shortlists"
        lede="Keep the candidates you find in named lists. Everyone at your company sees the same lists; candidates are never told."
      />

      {!me ? (
        <Notice tone="error" title="Couldn't load your company">
          The service didn&apos;t answer. Try again in a moment.
        </Notice>
      ) : !approved ? (
        <Notice title="Shortlists open once your company is approved">
          The Hyperlynx team checks every company before it can search candidates.
        </Notice>
      ) : !shortlists ? (
        <Notice tone="error" title="Couldn't load your shortlists">
          The service didn&apos;t answer. Try again in a moment.
        </Notice>
      ) : (
        <>
          <NewShortlistForm />
          {shortlists.length === 0 ? (
            <EmptyState
              title="No shortlists yet."
              description="Name one above, or add candidates from the search results with the list button on their card."
              action={
                <Link
                  href="/recruiter/search"
                  className="text-label text-text-primary underline-offset-4 hover:underline"
                >
                  Search candidates
                </Link>
              }
            />
          ) : (
            <div className="overflow-x-auto border border-border">
              <table className="w-full min-w-[480px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-border">
                    {["Shortlist", "Candidates", "Last change"].map((h, i) => (
                      <th
                        key={h}
                        scope="col"
                        className={`px-4 py-3 text-small font-normal text-text-secondary ${i === 1 ? "text-right" : ""}`}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shortlists.map((list) => (
                    <tr
                      key={list.id}
                      className="border-b border-border-subtle transition-colors duration-200 ease-standard last:border-b-0 hover:bg-neutral-tint"
                    >
                      <td className="max-w-md px-4 py-3">
                        <Link
                          href={`/recruiter/shortlists/${list.id}`}
                          className="text-label [overflow-wrap:anywhere] text-text-primary underline-offset-4 hover:underline"
                        >
                          {list.name}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-mono text-text-primary tabular">
                        {list.candidates}
                      </td>
                      <td className="px-4 py-3 font-mono text-mono text-text-secondary tabular">
                        {dateFormat.format(new Date(list.updatedAt))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}

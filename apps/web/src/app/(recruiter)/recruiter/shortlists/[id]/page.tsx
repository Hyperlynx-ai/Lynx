import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { EmptyState } from "@lynx/ui/components/states"

import { CandidateCard } from "@/components/recruiter/candidate-card"
import { DeleteShortlist, RemoveFromShortlist } from "@/components/recruiter/shortlist-controls"
import { requireCompany } from "@/lib/recruiter/api"
import { getShortlist } from "@/lib/recruiter/profiles"

export const metadata: Metadata = { title: "Shortlist" }

const UUID = /^[0-9a-f-]{36}$/i

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`

/**
 * One shortlist (6.3): its candidates as search cards (first name and
 * initial, read live; people who stop being findable drop out), each with
 * "View profile" and "Remove", and "Delete shortlist" at the end.
 */
export default async function ShortlistPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const me = await requireCompany()
  const { shortlist, status } = await getShortlist(id)
  if (status === 404) notFound()

  return (
    <div className="flex flex-col gap-gap-md">
      <div className="flex flex-col gap-2">
        <p className="text-small text-text-secondary">
          <Link href="/recruiter/shortlists" className="hover:text-text-primary">
            Shortlists
          </Link>{" "}
          / Shortlist
        </p>
        <Headline
          as="h1"
          size="title"
          title={shortlist?.name ?? "Shortlist"}
          lede={
            shortlist
              ? `${plural(shortlist.candidates.length, "candidate", "candidates")}, shared with everyone at ${me?.company?.name ?? "your company"}. Opening a profile may use one of the day's views.`
              : undefined
          }
        />
      </div>

      {status === 403 ? (
        <Notice title="Shortlists open once your company is approved">
          The Hyperlynx team checks every company before it can search candidates.
        </Notice>
      ) : !shortlist ? (
        <Notice tone="error" title="Couldn't load this shortlist">
          The service didn&apos;t answer. Try again in a moment.
        </Notice>
      ) : (
        <>
          {shortlist.candidates.length === 0 ? (
            <EmptyState
              title="No one on this shortlist yet."
              description="Search candidates and add them with the list button on their card or from their profile."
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
            <ul className="grid gap-4 md:grid-cols-2" aria-label="Candidates">
              {shortlist.candidates.map((c) => (
                <CandidateCard
                  key={c.candidateId}
                  c={c}
                  href={`/recruiter/candidates/${c.candidateId}`}
                  actions={
                    <RemoveFromShortlist
                      shortlistId={shortlist.id}
                      candidateId={c.candidateId}
                      name={c.shortName}
                    />
                  }
                />
              ))}
            </ul>
          )}
          <div className="border-t border-border pt-gap-md">
            <DeleteShortlist id={shortlist.id} name={shortlist.name} />
          </div>
        </>
      )}
    </div>
  )
}

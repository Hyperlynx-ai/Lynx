import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import { resultTitle } from "@lynx/shared/results"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"

import { OpenPoints, Sources } from "@/components/admin/customers/results"
import { WriteAgain } from "@/components/admin/customers/write-again"
import { Bullets, CvView } from "@/components/cv/cv-view"
import { LinkedinView } from "@/components/results/linkedin-view"
import { RoadmapView } from "@/components/results/roadmap-view"
import { load } from "@/lib/customers/api"
import type { CustomerIntake } from "@/lib/intake/api"
import { longDate } from "@/lib/intake/dates"
import type { Result, ResultPage } from "@/lib/results/api"

export const metadata: Metadata = { title: "Admin · Draft" }

/** One draft: what to look at first, the document, and where it all comes from. */
export default async function AdminResultPage({
  params,
}: {
  params: Promise<{ id: string; item: string }>
}) {
  const { id, item } = await params
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^(cv-[123]|linkedin|roadmap)$/.test(item)) notFound()
  const [{ data, status }, person] = await Promise.all([
    load<ResultPage>(`/admin/customers/${id}/results/${item}`),
    load<CustomerIntake>(`/admin/customers/${id}/intake`),
  ])
  if (status === 404) notFound()
  const customer = person.data?.customer
  const result = data?.result
  const draft = result?.draft

  return (
    <div className="flex flex-col gap-gap-lg">
      <div className="flex flex-col gap-gap-md">
        <Link
          href={`/admin/customers/${id}`}
          className="self-start text-label [overflow-wrap:anywhere] text-text-secondary transition-colors duration-200 ease-standard hover:text-text-primary"
        >
          ← {customer?.name ?? customer?.email ?? "Customer"}
        </Link>
        <Headline
          as="h1"
          size="title"
          title={
            <span className="[overflow-wrap:anywhere]">
              {result ? resultTitle(result.kind, result.role) : "Draft"}
            </span>
          }
          lede={
            draft
              ? `Draft ${draft.version}, written on ${longDate(draft.writtenAt)}. Only our team sees it.`
              : undefined
          }
        />
        {result ? <StateNotice result={result} /> : null}
      </div>
      {!data ? (
        <Notice tone="error" title="Couldn't load this draft">
          The API didn&apos;t answer (HTTP {status}). Try again in a moment.
        </Notice>
      ) : (
        <>
          {draft ? (
            <>
              <section aria-labelledby="open" className="flex flex-col gap-gap-md">
                <h2 id="open" className="text-title text-text-primary">
                  To check
                </h2>
                <OpenPoints checks={data.checks} />
              </section>
              {data.cv?.missing.length ? (
                <section aria-labelledby="missing" className="flex flex-col gap-gap-md">
                  <h2 id="missing" className="text-title text-text-primary">
                    Asked for, but not shown
                  </h2>
                  <p className="max-w-[62ch] text-body text-text-secondary">
                    The posting wants these, and nothing the customer told us shows them. If they do
                    have one, ask them, and it goes into the next draft.
                  </p>
                  <Bullets items={data.cv.missing} />
                </section>
              ) : null}
              <section aria-labelledby="document" className="flex flex-col gap-gap-md">
                <h2 id="document" className="text-title text-text-primary">
                  The draft
                </h2>
                {data.cv ? <CvView cv={data.cv.cv} /> : null}
                {data.linkedin ? <LinkedinView doc={data.linkedin} /> : null}
                {data.roadmap ? <RoadmapView doc={data.roadmap} /> : null}
              </section>
              <details className="border-y border-border py-gap-md">
                <summary className="cursor-pointer text-heading text-text-primary">
                  Where each sentence comes from
                </summary>
                <div className="mt-gap-md">
                  <Sources checks={data.checks} />
                </div>
              </details>
            </>
          ) : null}
          {result?.state === "ready" || result?.state === "failed" ? (
            <WriteAgain customer={id} item={item} />
          ) : null}
        </>
      )}
    </div>
  )
}

function StateNotice({ result }: { result: Result }) {
  const older = result.draft ? " Until then, this is the last one." : ""
  if (result.state === "due") {
    return (
      <Notice title={result.draft ? "A new draft is written tonight" : "Written tonight"}>
        Lynx writes at night, with everything the customer has told us by then.{older}
      </Notice>
    )
  }
  if (result.state === "waiting") {
    return (
      <Notice title="Waiting for the customer">
        Lynx writes this once the form is sent and every question of ours is answered.{older}
      </Notice>
    )
  }
  if (result.state === "failed") {
    return (
      <Notice tone="error" title="Lynx couldn't write this">
        It tried three times. Ask for a new draft below, and tell the developers if it fails again.
      </Notice>
    )
  }
  return null
}

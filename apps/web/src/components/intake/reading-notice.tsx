"use client"

import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"
import { LoadingState } from "@lynx/ui/components/states"

import { intakeError } from "@/lib/intake/errors"

/** Why Lynx reads first: people then confirm instead of typing. */
export type Reading = "busy" | { error: string } | null

/** Shown on the steps that Lynx fills in, until it has. */
export function ReadingNotice(props: {
  reading: Reading
  /** What has to be there before Lynx can read. */
  before: { text: string; open: () => void } | null
  onRead: (withoutLynx: boolean) => void
}) {
  if (props.before) {
    return (
      <Notice title="Lynx fills this in from your documents">
        <p>{props.before.text}</p>
        <Button variant="heroSecondary" className="mt-gap-sm" onClick={props.before.open}>
          Go there
        </Button>
      </Notice>
    )
  }
  if (props.reading && props.reading !== "busy") {
    return (
      <Notice tone="error" title="Your documents weren't read">
        <p>{intakeError(props.reading.error)}</p>
        <div className="mt-gap-sm flex flex-wrap gap-gap-sm">
          <Button variant="heroSecondary" onClick={() => props.onRead(false)}>
            Try again
          </Button>
          <Button variant="heroSecondary" onClick={() => props.onRead(true)}>
            Fill it in myself
          </Button>
        </div>
      </Notice>
    )
  }
  return (
    <div className="flex flex-col gap-2 border border-border p-6">
      <LoadingState label="lynx is reading your documents" />
      <p className="max-w-[62ch] text-body text-text-secondary">
        It notes what they say about each of your jobs, and what the job postings ask for that they
        don&apos;t show. This takes less than a minute.
      </p>
    </div>
  )
}

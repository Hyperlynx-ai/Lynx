"use client"

import { useState } from "react"

import { Checkbox } from "@lynx/ui/components/checkbox"
import { Notice } from "@lynx/ui/components/notice"

import { updateSharing } from "@/lib/interviews/actions"

/**
 * What recruiters see of a verification interview (chunk 5.5): the results
 * (score and badge) and, with them, the recording. Each change is saved at
 * once and recorded as consent (policy PRIV-03).
 */
export function SharingChoices({
  interviewId,
  shareResults,
  shareRecording,
}: {
  interviewId: string
  shareResults: boolean
  shareRecording: boolean
}) {
  const [choices, setChoices] = useState({ shareResults, shareRecording })
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  async function change(next: { shareResults?: boolean; shareRecording?: boolean }) {
    setPending(true)
    setFailed(false)
    const result = await updateSharing(interviewId, next).catch(() => null)
    if (result?.ok) setChoices(result.data)
    else setFailed(true)
    setPending(false)
  }

  return (
    <div className="flex flex-col gap-gap-sm">
      <Checkbox
        checked={choices.shareResults}
        disabled={pending}
        onChange={(e) => void change({ shareResults: e.target.checked })}
        label="Share my results with recruiters"
        description="Recruiters you apply to see your score and the Lynx Verified badge."
      />
      <Checkbox
        checked={choices.shareResults && choices.shareRecording}
        disabled={pending || !choices.shareResults}
        onChange={(e) => void change({ shareRecording: e.target.checked })}
        label="Also share the recording"
        description="Recruiters you apply to can watch it while we keep it."
      />
      {failed ? (
        <Notice tone="error" title="Your choice wasn't saved">
          Something went wrong on our side. Try again.
        </Notice>
      ) : null}
    </div>
  )
}

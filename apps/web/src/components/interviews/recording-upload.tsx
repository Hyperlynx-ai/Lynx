"use client"

import { useEffect, useRef, useState } from "react"

import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"

import { recordingSaved, startRecordingUpload } from "@/lib/interviews/actions"
import type { Recording } from "@/lib/interviews/recorder"
import { uploadRecording } from "@/lib/interviews/upload"

const sizeFormat = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 })

/**
 * Saves the interview's recording after the room (chunk 5.5): asks apps/api
 * for a signed link, uploads the file straight to Storage with progress, then
 * has the API check it. The file lives only in this page until then, so the
 * page warns before it's closed, and a failed upload can be tried again.
 */
export function RecordingUpload({
  interviewId,
  recording,
}: {
  interviewId: string
  recording: Recording
}) {
  const [phase, setPhase] = useState<"uploading" | "saved" | "failed">("uploading")
  const [progress, setProgress] = useState(0)
  const started = useRef(false)

  async function upload() {
    setPhase("uploading")
    setProgress(0)
    try {
      const link = await startRecordingUpload(interviewId, {
        mediaType: recording.mediaType,
        bytes: recording.blob.size,
      })
      if (!link.ok) {
        // Saved already (another try finished): nothing to do.
        if (link.error === "recording_saved") return setPhase("saved")
        throw new Error(link.error)
      }
      await uploadRecording(link.data.uploadUrl, recording.blob, setProgress)
      const saved = await recordingSaved(interviewId)
      if (!saved.ok) throw new Error(saved.error)
      setPhase("saved")
    } catch {
      setPhase("failed")
    }
  }

  // Upload once (React's development double-mount runs this twice).
  useEffect(() => {
    if (!started.current) {
      started.current = true
      void upload()
    }
    // upload only reads props and stable setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The recording is only in this page until it's uploaded.
  useEffect(() => {
    if (phase === "saved") return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [phase])

  const megabytes = sizeFormat.format(recording.blob.size / 1_000_000)

  if (phase === "failed") {
    return (
      <Notice tone="error" title="Your recording didn't upload">
        Check your connection and try again. Keep this page open: the recording is only on this
        device until it uploads.
        <span className="mt-3 block">
          <Button type="button" variant="heroSecondary" onClick={() => void upload()}>
            Upload again
          </Button>
        </span>
      </Notice>
    )
  }

  if (phase === "saved") {
    return (
      <p className="flex items-center gap-2 text-body text-text-secondary">
        <span aria-hidden="true" className="size-2 shrink-0 rounded-pill bg-accent" />
        Recording saved ({megabytes} MB). You can watch it with the transcript.
      </p>
    )
  }

  const percent = Math.round(progress * 100)
  return (
    <div className="flex max-w-xl flex-col gap-2">
      <p className="flex items-baseline justify-between gap-gap-sm text-body text-text-secondary">
        <span>Saving your recording ({megabytes} MB). Keep this page open.</span>
        <span className="font-mono text-mono text-text-primary tabular">{percent}%</span>
      </p>
      <div
        role="progressbar"
        aria-label="Recording upload"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1 w-full bg-neutral-tint"
      >
        <div className="h-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      {recording.limitReached ? (
        <p className="text-small text-text-secondary">
          The recording stopped early because it reached the size limit; the transcript has the
          whole interview.
        </p>
      ) : null}
    </div>
  )
}

import { RECORDING_KEEP_DAYS, type RecordingStatus } from "@lynx/shared/interviews"
import { EmptyState } from "@lynx/ui/components/states"

import { day } from "@/lib/interviews/copy"

export type RecordingInfo = {
  status: RecordingStatus
  keptUntil: string | null
  url: string | null
} | null

/**
 * A verification interview's recording (chunk 5.5): the player while it's
 * kept, or what happened to it. The link works for an hour; reloading the
 * page makes a new one.
 */
export function RecordingPanel({
  recording,
  shared,
}: {
  recording: RecordingInfo
  shared: boolean
}) {
  if (recording?.status === "ready" && recording.url) {
    return (
      <div className="flex flex-col gap-gap-sm">
        {/* The transcript below is the text version of everything said. */}
        <video
          controls
          playsInline
          preload="metadata"
          src={recording.url}
          aria-label="Recording of the interview"
          className="aspect-video w-full border border-border bg-surface"
        />
        <p className="max-w-[62ch] text-small text-text-secondary">
          {recording.keptUntil ? `Kept until ${day(recording.keptUntil)}, then deleted. ` : null}
          You and the Hyperlynx team can watch it
          {shared ? ", and so can recruiters you apply to" : ""}.
        </p>
      </div>
    )
  }
  const states: Record<string, { title: string; description: string }> = {
    uploading: {
      title: "The recording is still uploading.",
      description:
        "It uploads from the browser you took the interview in. Check back in a few minutes.",
    },
    failed: {
      title: "The recording didn't upload.",
      description: "There's nothing to watch, but the transcript below has the whole interview.",
    },
    deleted: {
      title: "The recording was deleted.",
      description: `We keep recordings for ${RECORDING_KEEP_DAYS} days${
        recording?.keptUntil ? `; this one went on ${day(recording.keptUntil)}` : ""
      }. The transcript stays.`,
    },
  }
  const state = (recording && states[recording.status]) ?? {
    title: "No recording was saved.",
    description:
      "The browser didn't record this interview. The transcript below has what was said.",
  }
  return <EmptyState title={state.title} description={state.description} />
}

"use client"

import { type TrackReference, useMultibandTrackVolume } from "@livekit/components-react"

import { cn } from "@lynx/ui/lib/utils"

const BARS = 7

/**
 * Lynx in the interview room: a band of mint bars that move with Lynx's
 * voice (the marketing bar-band motif), not a fake face (components.md,
 * Interview room). Dim while Lynx listens. Decorative: the state is also
 * written next to it.
 */
export function LynxBars({ track, speaking }: { track?: TrackReference; speaking: boolean }) {
  const volumes = useMultibandTrackVolume(track, { bands: BARS, loPass: 100, hiPass: 600 })
  const bars = volumes.length === BARS ? volumes : Array<number>(BARS).fill(0)
  return (
    <div aria-hidden="true" className="flex h-24 items-center gap-2 md:h-32 md:gap-3">
      {bars.map((volume, i) => (
        <span
          key={i}
          className={cn(
            "h-full w-2.5 origin-center bg-accent transition-opacity duration-200 ease-standard md:w-3.5",
            speaking ? "opacity-100" : "opacity-40"
          )}
          style={{ transform: `scaleY(${0.06 + 0.94 * Math.min(1, volume * 1.6)})` }}
        />
      ))}
    </div>
  )
}

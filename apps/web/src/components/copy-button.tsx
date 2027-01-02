"use client"

import { Check, Copy } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@lynx/ui/components/button"

/** Copies `text` and says so for a moment. */
export function CopyButton(props: {
  text: string
  label: string
  /** What screen readers hear, when several buttons have the same label. */
  name?: string
  variant?: "link" | "heroSecondary"
  onCopied?: () => void
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle")
  useEffect(() => {
    if (state !== "copied") return
    const timer = setTimeout(() => setState("idle"), 2000)
    return () => clearTimeout(timer)
  }, [state])

  return (
    <Button
      variant={props.variant ?? "link"}
      aria-label={state === "idle" ? props.name : undefined}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(props.text)
        } catch {
          setState("failed")
          return
        }
        setState("copied")
        props.onCopied?.()
      }}
    >
      {state === "copied" ? (
        <Check aria-hidden="true" className="size-4" />
      ) : (
        <Copy aria-hidden="true" className="size-4" />
      )}
      <span aria-live="polite">
        {state === "copied" ? "Copied" : state === "failed" ? "Copying is blocked" : props.label}
      </span>
    </Button>
  )
}

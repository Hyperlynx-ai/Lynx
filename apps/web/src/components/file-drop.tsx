"use client"

import { useRef, useState, type ChangeEvent, type DragEvent } from "react"

import { Button } from "@lynx/ui/components/button"
import { cn } from "@lynx/ui/lib/utils"

/**
 * A dashed box to drop one file on, with a button to choose it. While `busy` is
 * set it shows that instead and takes no file.
 */
export function FileDrop(props: {
  /** What screen readers call the file control. */
  label: string
  accept: string
  /** Formats and size, next to the button. */
  formats: string
  button?: string
  primary?: boolean
  compact?: boolean
  busy?: React.ReactNode
  onFile: (file: File) => void
  children: React.ReactNode
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const busy = Boolean(props.busy)

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // So that the same file can be chosen again.
    event.target.value = ""
    if (file) props.onFile(file)
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer.files[0]
    if (file && !busy) props.onFile(file)
  }

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault()
        if (!busy) setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cn(
        "flex flex-col items-start gap-gap-md border border-dashed border-border transition-colors duration-200 ease-standard",
        props.compact ? "p-6" : "p-8 md:p-10",
        dragging && "border-accent"
      )}
    >
      {props.busy ?? (
        <>
          {props.children}
          <div className="flex flex-wrap items-center gap-gap-md">
            <Button
              type="button"
              variant={props.primary ? "heroPrimary" : "heroSecondary"}
              onClick={() => inputRef.current?.click()}
            >
              {props.button ?? "Choose a file"}
            </Button>
            <span className="text-small text-text-secondary">{props.formats}</span>
          </div>
        </>
      )}
      <input
        ref={inputRef}
        type="file"
        accept={props.accept}
        className="sr-only"
        aria-label={props.label}
        onChange={onChange}
        disabled={busy}
      />
    </div>
  )
}

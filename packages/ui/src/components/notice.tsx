import * as React from "react"

import { cn } from "@lynx/ui/lib/utils"

type NoticeProps = {
  /** `info` = neutral; `error` = something went wrong; `success` = done. */
  tone?: "info" | "error" | "success"
  title?: React.ReactNode
  children?: React.ReactNode
  className?: string
}

const marker = { info: "i", error: "!", success: "✓" } as const

/**
 * A ruled message box for form results and page notices. Tone is shown by the
 * edge and a mono marker: red for errors, mint for success (never fills).
 */
function Notice({ tone = "info", title, children, className }: NoticeProps) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex gap-gap-sm border border-border p-4",
        tone === "error" && "border-error",
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "font-mono text-mono",
          tone === "success" ? "text-accent" : tone === "error" ? "text-error" : "text-text-primary"
        )}
      >
        {marker[tone]}
      </span>
      <div className="flex min-w-0 flex-col gap-1 [overflow-wrap:anywhere]">
        {title ? <p className="text-label text-text-primary">{title}</p> : null}
        {children ? <div className="text-body text-text-secondary">{children}</div> : null}
      </div>
    </div>
  )
}

export { Notice, type NoticeProps }

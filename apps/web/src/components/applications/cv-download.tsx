"use client"

import { Download } from "lucide-react"
import { useState } from "react"

import type { CvData } from "@lynx/shared/cv"
import { Button } from "@lynx/ui/components/button"

import { exportFileName } from "@/lib/cv-export/layout"

/** Downloads a CV version as a PDF in the classic template (made in the browser). */
export function CvDownload({ cv }: { cv: CvData }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function download() {
    setBusy(true)
    setFailed(false)
    try {
      const { renderCvPdf } = await import("@/lib/cv-export/pdf")
      const blob = await renderCvPdf(cv, "classic")
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = exportFileName(cv, "pdf")
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <span className="flex flex-wrap items-center gap-gap-sm">
      <Button type="button" variant="heroSecondary" disabled={busy} onClick={download}>
        <Download aria-hidden="true" className="size-4" />
        {busy ? "Preparing PDF" : "Download CV"}
      </Button>
      {failed ? (
        <span className="text-small text-error">The PDF wasn&apos;t created. Try again.</span>
      ) : null}
    </span>
  )
}

"use client"

import { useState } from "react"

import { MAX_CV_BYTES } from "@lynx/shared/cv"

import { uploadToCvs } from "@/lib/cv/upload"
import type { Intake } from "@/lib/intake/api"
import { addDocument, type IntakeResult } from "@/lib/intake/requests"

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}

export type Upload = {
  phase: "uploading" | "reading" | null
  /** An error code of the API, or of the checks before it. */
  error: string | null
  start: (file: File) => void
}

/**
 * Uploads one of the two documents and has Lynx read it. Kept in the form, not
 * in its first step, so that it goes on while people fill in another one.
 */
export function useUpload(props: {
  programme: string
  userId: string
  document: "cv" | "linkedin"
  onRead: (intake: Intake) => void
}): Upload {
  const { programme, userId, document } = props
  const [phase, setPhase] = useState<Upload["phase"]>(null)
  const [error, setError] = useState<string | null>(null)

  async function upload(file: File) {
    setError(null)
    const extension = file.name.split(".").pop()?.toLowerCase() ?? ""
    const mediaType = TYPES[extension]
    if (!mediaType || (document === "linkedin" && extension !== "pdf")) {
      return setError("wrong_type")
    }
    if (file.size > MAX_CV_BYTES) return setError("too_large")
    if (file.size === 0) return setError("invalid_file")
    setPhase("uploading")
    const path = await uploadToCvs(userId, file, { extension, mediaType })
    let result: IntakeResult = { ok: false, error: "upload_failed" }
    if (path) {
      setPhase("reading")
      result = await addDocument(programme, document, {
        path,
        fileName: file.name.slice(0, 255),
        sizeBytes: file.size,
        // LinkedIn makes PDFs only.
        ...(document === "cv" ? { mediaType } : {}),
      })
    }
    setPhase(null)
    if (result.ok) props.onRead(result.intake)
    else setError(result.error)
  }

  return { phase, error, start: (file) => void upload(file) }
}

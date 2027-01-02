"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { MAX_CV_BYTES, type CvMediaType } from "@lynx/shared/cv"
import { Notice } from "@lynx/ui/components/notice"
import { LoadingState } from "@lynx/ui/components/states"

import { registerCv } from "@/app/(candidate)/app/cv/actions"
import { FileDrop } from "@/components/file-drop"
import { uploadToCvs } from "@/lib/cv/upload"

import { cvErrorMessage, isSavedFileError } from "./messages"

const TYPES: Record<string, CvMediaType> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}

type Phase = "idle" | "uploading" | "reading"

/** The file's type from its extension (browsers often leave DOCX types empty). */
function typeOf(file: File): { extension: string; mediaType: CvMediaType } | null {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? ""
  const mediaType = TYPES[extension]
  return mediaType ? { extension, mediaType } : null
}

/**
 * Upload a CV: the file goes straight from the browser to the private `cvs`
 * bucket, then the API registers it and Lynx reads it (about 20 seconds).
 */
export function CvUpload({ userId, compact = false }: { userId: string; compact?: boolean }) {
  const router = useRouter()
  const [phase, setPhase] = useState<Phase>("idle")
  const [error, setError] = useState<string | null>(null)

  async function upload(file: File) {
    setError(null)
    const type = typeOf(file)
    if (!type) return setError(cvErrorMessage("wrong_type"))
    if (file.size > MAX_CV_BYTES) return setError(cvErrorMessage("too_large"))
    if (file.size === 0) return setError(cvErrorMessage("invalid_file"))

    setPhase("uploading")
    const path = await uploadToCvs(userId, file, type)
    if (!path) {
      setPhase("idle")
      return setError(cvErrorMessage("upload_failed"))
    }

    setPhase("reading")
    const result = await registerCv({
      path,
      fileName: file.name.slice(0, 255),
      mediaType: type.mediaType,
      sizeBytes: file.size,
    })
    setPhase("idle")
    if (!result.ok && !isSavedFileError(result.error)) setError(cvErrorMessage(result.error))
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-gap-sm">
      <FileDrop
        label="CV file"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        formats="PDF or DOCX, up to 10 MB"
        primary={!compact}
        compact={compact}
        onFile={(file) => void upload(file)}
        busy={
          phase === "idle" ? undefined : (
            <div className="flex flex-col gap-2">
              <LoadingState
                label={phase === "uploading" ? "uploading your cv" : "lynx is reading your cv"}
              />
              {phase === "reading" ? (
                <p className="text-body text-text-secondary">
                  This takes about 20 seconds. Keep this page open.
                </p>
              ) : null}
            </div>
          )
        }
      >
        <p className="text-label">
          <span className="text-text-primary">
            {compact ? "Upload a new CV." : "Drop your CV here."}
          </span>
          <span className="text-text-secondary">
            {" "}
            Lynx reads it and fills in your profile. You can check and correct everything.
          </span>
        </p>
      </FileDrop>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  )
}

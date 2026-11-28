"use client"

import { useRouter } from "next/navigation"
import { useRef, useState } from "react"

import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"

import { setLogo, startLogoUpload } from "@/lib/recruiter/actions"
import { createClient } from "@/lib/supabase/client"

import { CompanyLogo } from "./company-logo"

const TYPES = ["image/png", "image/jpeg", "image/webp"]
const MAX_BYTES = 2 * 1024 * 1024

/** Upload or remove the company logo (PNG, JPG or WebP, up to 2 MB). */
export function LogoUpload({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function upload(file: File) {
    setError(null)
    if (!TYPES.includes(file.type)) return setError("Use a PNG, JPG or WebP image.")
    if (file.size > MAX_BYTES) return setError("Use an image under 2 MB.")
    setPending(true)
    try {
      const start = await startLogoUpload(file.type)
      if (!start.ok) throw new Error(start.error)
      const { bucket, path, token } = start.data
      const { error: uploadError } = await createClient()
        .storage.from(bucket)
        .uploadToSignedUrl(path, token, file, { contentType: file.type })
      if (uploadError) throw uploadError
      const saved = await setLogo(path)
      if (!saved.ok) throw new Error(saved.error)
      router.refresh()
    } catch {
      setError("The logo didn't upload. Try again.")
    } finally {
      setPending(false)
      if (input.current) input.current.value = ""
    }
  }

  async function remove() {
    setPending(true)
    const result = await setLogo(null)
    setPending(false)
    if (!result.ok) return setError("The logo wasn't removed. Try again.")
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-gap-sm">
      <div className="flex flex-wrap items-center gap-gap-sm">
        <CompanyLogo name={name} logoUrl={logoUrl} size="lg" />
        <input
          ref={input}
          id="company-logo"
          type="file"
          accept={TYPES.join(",")}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void upload(file)
          }}
        />
        <Button
          type="button"
          variant="heroSecondary"
          disabled={pending}
          onClick={() => input.current?.click()}
        >
          {pending ? "Uploading" : logoUrl ? "Replace logo" : "Upload logo"}
        </Button>
        {logoUrl ? (
          <Button type="button" variant="link" disabled={pending} onClick={remove}>
            Remove logo
          </Button>
        ) : null}
      </div>
      <p className="text-small text-text-secondary">
        PNG, JPG or WebP, up to 2 MB. A square image works best.
      </p>
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  )
}

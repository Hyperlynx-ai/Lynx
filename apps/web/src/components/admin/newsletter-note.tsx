"use client"

import { useState } from "react"

import { NEWSLETTER_NOTE_MAX } from "@lynx/shared/emails"
import { Button } from "@lynx/ui/components/button"
import { Field } from "@lynx/ui/components/field"
import { Notice } from "@lynx/ui/components/notice"
import { Textarea } from "@lynx/ui/components/textarea"

import { saveNewsletterNote } from "@/app/admin/emails/actions"

const ERRORS: Record<string, string> = {
  issue_sent: "That newsletter has gone out. Reload the page to write the next one's note.",
}

/** The team's own words in the next newsletter (chunk 8.3). */
export function NewsletterNote({ issue, note }: { issue: string; note: string }) {
  const [text, setText] = useState(note)
  const [saved, setSaved] = useState(note)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const changed = text.trim() !== saved

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setPending(true)
    setError(null)
    setDone(null)
    const next = text.trim()
    const result = await saveNewsletterNote({ issue, note: next }).catch(() => ({ error: "" }))
    setPending(false)
    if ("error" in result) {
      setError(ERRORS[result.error] ?? "The note wasn't saved. Try again in a moment.")
      return
    }
    setSaved(next)
    setDone(next ? "Note saved." : "Note removed.")
  }

  return (
    <form onSubmit={save} className="flex flex-col items-start gap-gap-sm">
      <Field
        htmlFor="newsletter-note"
        label="Your note"
        hint={`Plain text, at most ${NEWSLETTER_NOTE_MAX.toLocaleString("en")} characters. Leave it empty for no note.`}
        error={error ?? undefined}
        className="w-full"
      >
        <Textarea
          id="newsletter-note"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setDone(null)
          }}
          maxLength={NEWSLETTER_NOTE_MAX}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "newsletter-note-error" : "newsletter-note-hint"}
        />
      </Field>
      <Button type="submit" variant="heroSecondary" disabled={pending || !changed}>
        {pending ? "Saving…" : "Save note"}
      </Button>
      {done ? <Notice tone="success">{done}</Notice> : null}
    </form>
  )
}

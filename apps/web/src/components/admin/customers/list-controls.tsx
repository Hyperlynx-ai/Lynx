"use client"

import { useState, useTransition } from "react"

import { Button } from "@lynx/ui/components/button"

import { dismissRow, readListNow, setListActive } from "@/app/admin/customers/actions"
import { Switch } from "@/components/switch"
import { customerError } from "@/lib/customers/errors"

/** Reads a Google Sheet now, or stops and starts the automatic reading. */
export function SheetControls(props: { id: string; name: string; isActive: boolean }) {
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null)
  const [pending, startTransition] = useTransition()

  const read = () =>
    startTransition(async () => {
      setMessage(null)
      const result = await readListNow(props.id)
      if (!result.ok) return setMessage({ error: true, text: customerError(result.error) })
      const { added, updated } = result.data.counts
      setMessage({
        error: false,
        text: added || updated ? `${added} added, ${updated} corrected.` : "Nothing new.",
      })
    })
  const toggle = () =>
    startTransition(async () => {
      setMessage(null)
      const result = await setListActive(props.id, !props.isActive)
      if (!result.ok) setMessage({ error: true, text: customerError(result.error) })
    })

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
      <span className="flex items-center gap-3 text-body text-text-secondary">
        <Switch
          checked={props.isActive}
          label={`Read ${props.name} automatically`}
          disabled={pending}
          onClick={toggle}
        />
        Read automatically
      </span>
      <Button variant="link" disabled={pending} onClick={read}>
        {pending ? "Reading" : "Read now"}
      </Button>
      {message ? (
        <p
          role={message.error ? "alert" : "status"}
          className={message.error ? "text-small text-error" : "text-small text-text-secondary"}
        >
          {message.text}
        </p>
      ) : null}
    </div>
  )
}

/** "I've seen this": hides a row until something new is wrong with it. */
export function DismissRow({
  listId,
  rowKey,
  line,
}: {
  listId: string
  rowKey: string
  line: number
}) {
  const [failed, setFailed] = useState(false)
  const [pending, startTransition] = useTransition()
  return (
    <Button
      variant="link"
      disabled={pending}
      aria-label={`Hide line ${line}`}
      onClick={() => startTransition(async () => setFailed(!(await dismissRow(listId, rowKey)).ok))}
    >
      {pending ? "Hiding" : failed ? "Try again" : "Hide"}
    </Button>
  )
}

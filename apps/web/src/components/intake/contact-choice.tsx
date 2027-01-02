"use client"

import { useId, useOptimistic, useTransition } from "react"

import { Switch } from "@/components/switch"
import { setMayContact } from "@/lib/intake/actions"

/** Whether we may write to them about other services; changes at once. */
export function ContactChoice(props: { programme: string; on: boolean }) {
  const id = useId()
  const [on, setOn] = useOptimistic(props.on)
  const [pending, startTransition] = useTransition()
  return (
    <div className="flex items-start justify-between gap-gap-md">
      <div>
        <p className="text-label text-text-primary">Tell me about other Hyperlynx services</p>
        <p id={id} className="mt-1 text-body text-text-secondary">
          Now and then, by email, phone or WhatsApp.
        </p>
      </div>
      <Switch
        checked={on}
        label="Tell me about other Hyperlynx services"
        describedBy={id}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setOn(!on)
            await setMayContact(props.programme, !on)
          })
        }
      />
    </div>
  )
}

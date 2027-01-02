"use client"

import { useState, useTransition } from "react"

import { Button } from "@lynx/ui/components/button"

import { customerError } from "@/lib/customers/errors"

/** A step that is said before it is done. */
export function Confirmed(props: {
  label: string
  ask: string
  yes: string
  variant?: "link" | "heroSecondary"
  act: () => Promise<{ ok: true } | { ok: false; error: string }>
}) {
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  if (!asking) {
    return (
      <Button
        variant={props.variant ?? "link"}
        className="self-start"
        onClick={() => setAsking(true)}
      >
        {props.label}
      </Button>
    )
  }
  return (
    <div className="flex max-w-[62ch] flex-col items-start gap-2">
      <p className="text-body text-text-secondary">{props.ask}</p>
      <div className="flex gap-4">
        <Button
          variant="link"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await props.act()
              if (result.ok) setAsking(false)
              else setError(customerError(result.error))
            })
          }
        >
          {pending ? "Working" : props.yes}
        </Button>
        <Button variant="link" className="text-text-secondary" onClick={() => setAsking(false)}>
          Keep
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-small text-error">
          {error}
        </p>
      ) : null}
    </div>
  )
}

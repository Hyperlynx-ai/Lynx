"use client"

import { useState, useTransition } from "react"

import { Button } from "@lynx/ui/components/button"

import { actOnCustomer, linkShared, type CustomerAction } from "@/app/admin/customers/actions"
import { CopyButton } from "@/components/copy-button"
import type { Customer } from "@/lib/customers/api"
import { customerError } from "@/lib/customers/errors"

/** What each action does, said before it is done. */
const CONFIRM: Record<CustomerAction, { ask: string; yes: string }> = {
  "new-link": { ask: "The old link stops working.", yes: "Make a new link" },
  cancel: { ask: "They lose access to the programme.", yes: "Cancel the place" },
  restore: { ask: "They get their place back.", yes: "Give it back" },
  erase: {
    ask: "Name, email, phone and note are deleted and the place is cancelled. This can't be undone.",
    yes: "Delete their details",
  },
}

/** Copying a customer's personal link, and the rarer things behind "More". */
export function CustomerActions({ customer }: { customer: Customer }) {
  const [open, setOpen] = useState(false)
  const [asking, setAsking] = useState<CustomerAction | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const who = customer.name ?? customer.email
  if (!who) return null

  const act = (action: CustomerAction) =>
    startTransition(async () => {
      setError(null)
      const result = await actOnCustomer(customer.id, action)
      if (!result.ok) return setError(customerError(result.error))
      setAsking(null)
      setOpen(false)
    })
  const choice = (action: CustomerAction, label: string) => (
    <Button variant="link" className="text-small" onClick={() => setAsking(action)}>
      {label}
    </Button>
  )

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex items-center gap-4">
        {customer.link ? (
          <CopyButton
            text={customer.link}
            label="Copy link"
            name={`Copy ${who}'s link`}
            onCopied={() => startTransition(async () => void (await linkShared([customer.id])))}
          />
        ) : null}
        <Button
          variant="link"
          className="text-text-secondary hover:text-text-primary"
          aria-expanded={open}
          aria-label={`${open ? "Close" : "More for"} ${who}`}
          onClick={() => {
            setOpen(!open)
            setAsking(null)
            setError(null)
          }}
        >
          {open ? "Close" : "More"}
        </Button>
      </div>
      {open && !asking ? (
        <div className="flex flex-col items-start gap-2">
          {customer.status === "open" ? choice("new-link", "New link") : null}
          {customer.status === "cancelled"
            ? choice("restore", "Give the place back")
            : choice("cancel", "Cancel the place")}
          {choice("erase", "Delete their details")}
        </div>
      ) : null}
      {asking ? (
        <div className="flex max-w-72 flex-col items-start gap-2">
          <p className="text-small text-text-secondary">{CONFIRM[asking].ask}</p>
          <div className="flex gap-4">
            <Button
              variant="link"
              className="text-small"
              disabled={pending}
              onClick={() => act(asking)}
            >
              {pending ? "Working" : CONFIRM[asking].yes}
            </Button>
            <Button
              variant="link"
              className="text-small text-text-secondary"
              onClick={() => setAsking(null)}
            >
              Keep
            </Button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="max-w-72 text-small text-error">
          {error}
        </p>
      ) : null}
    </div>
  )
}

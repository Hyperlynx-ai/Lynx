"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition, type FormEvent } from "react"

import { Button } from "@lynx/ui/components/button"
import { Input } from "@lynx/ui/components/input"

import {
  createShortlist,
  deleteShortlist,
  removeFromShortlist,
} from "@/lib/recruiter/profile-actions"

const ERRORS: Record<string, string> = {
  shortlist_limit: "Your company has 100 shortlists. Delete one first.",
  invalid_input: "Name the shortlist in 80 characters or fewer.",
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="text-small text-error">
      <span className="font-mono">!</span> {text}
    </p>
  ) : null
}

/** "New shortlist" on the shortlists page: names one and opens it. */
export function NewShortlistForm() {
  const router = useRouter()
  const [name, setName] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    setError(null)
    start(async () => {
      const result = await createShortlist(name)
      if (result.ok) router.push(`/recruiter/shortlists/${result.data.shortlist.id}`)
      else setError(ERRORS[result.error] ?? "That didn't save. Try again.")
    })
  }

  return (
    <form onSubmit={submit} aria-label="New shortlist" className="flex flex-col gap-2">
      <div className="flex flex-col gap-gap-sm md:flex-row md:items-end">
        <label className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="text-label text-text-primary">Shortlist name</span>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            placeholder="Frontend, Q1 hires"
            aria-invalid={error ? true : undefined}
          />
        </label>
        <Button type="submit" variant="heroSecondary" disabled={pending || !name.trim()}>
          Create shortlist
        </Button>
      </div>
      <Problem text={error} />
    </form>
  )
}

/** "Remove" on a card in a shortlist, confirmed by a second click naming them. */
export function RemoveFromShortlist({
  shortlistId,
  candidateId,
  name,
}: {
  shortlistId: string
  candidateId: string
  name: string
}) {
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function remove() {
    setError(null)
    start(async () => {
      const result = await removeFromShortlist(shortlistId, candidateId)
      if (!result.ok) setError("That didn't work. Try again.")
    })
  }

  return (
    <span className="flex flex-col items-end gap-1">
      {confirming ? (
        <span className="flex items-center gap-gap-sm">
          <Button type="button" variant="link" onClick={() => setConfirming(false)}>
            Keep
          </Button>
          <Button type="button" variant="link" onClick={remove} disabled={pending}>
            Remove {name}
          </Button>
        </span>
      ) : (
        <Button type="button" variant="link" onClick={() => setConfirming(true)}>
          Remove
        </Button>
      )}
      <Problem text={error} />
    </span>
  )
}

/** "Delete shortlist", confirmed by a second click naming it. Candidates aren't told. */
export function DeleteShortlist({ id, name }: { id: string; name: string }) {
  const router = useRouter()
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function remove() {
    setError(null)
    start(async () => {
      const result = await deleteShortlist(id)
      if (result.ok || result.error === "not_found") router.push("/recruiter/shortlists")
      else setError("That didn't work. Try again.")
    })
  }

  return (
    <div className="flex flex-col gap-2">
      {confirming ? (
        <div className="flex flex-wrap items-center gap-x-gap-md gap-y-2">
          <p className="text-body text-text-secondary">
            The list goes for everyone at your company. The candidates aren&apos;t told.
          </p>
          <span className="flex max-w-full min-w-0 items-center gap-gap-sm">
            <Button type="button" variant="link" onClick={() => setConfirming(false)}>
              Keep
            </Button>
            <Button
              type="button"
              variant="heroSecondary"
              className="max-w-full min-w-0"
              onClick={remove}
              disabled={pending}
            >
              <span className="truncate">Delete {name}</span>
            </Button>
          </span>
        </div>
      ) : (
        <Button
          type="button"
          variant="link"
          className="self-start"
          onClick={() => setConfirming(true)}
        >
          Delete shortlist
        </Button>
      )}
      <Problem text={error} />
    </div>
  )
}

"use client"

import { useState, useTransition, type FormEvent } from "react"

import { Button } from "@lynx/ui/components/button"
import { Input } from "@lynx/ui/components/input"

import {
  addToShortlist,
  createShortlist,
  removeFromShortlist,
} from "@/lib/recruiter/profile-actions"

type List = { id: string; name: string; included: boolean }

const ERRORS: Record<string, string> = {
  shortlist_full: "That shortlist is full (200 people).",
  shortlist_limit: "Your company has 100 shortlists. Delete one first.",
  not_found: "That shortlist is gone. Reload the page.",
}

/**
 * The company's shortlists on a candidate's profile (6.3): a checkbox per
 * list puts the candidate on it or takes them off; "New shortlist" makes one
 * with them in it. Lists are shared by the company's recruiters.
 */
export function ProfileShortlists({
  candidateId,
  name,
  shortlists,
}: {
  candidateId: string
  name: string
  shortlists: List[]
}) {
  const [lists, setLists] = useState(shortlists)
  const [newName, setNewName] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function toggle(list: List) {
    setError(null)
    const next = !list.included
    setLists((ls) => ls.map((l) => (l.id === list.id ? { ...l, included: next } : l)))
    start(async () => {
      const result = next
        ? await addToShortlist(list.id, candidateId)
        : await removeFromShortlist(list.id, candidateId)
      if (!result.ok) {
        setLists((ls) => ls.map((l) => (l.id === list.id ? { ...l, included: !next } : l)))
        setError(ERRORS[result.error] ?? "That didn't save. Try again.")
      }
    })
  }

  function create(event: FormEvent) {
    event.preventDefault()
    if (!newName.trim()) return
    setError(null)
    start(async () => {
      const result = await createShortlist(newName, candidateId)
      if (result.ok) {
        const { id, name: listName } = result.data.shortlist
        setLists((ls) => [{ id, name: listName, included: true }, ...ls])
        setNewName("")
      } else setError(ERRORS[result.error] ?? "That didn't save. Try again.")
    })
  }

  return (
    <div className="flex flex-col gap-gap-sm">
      {lists.length ? (
        <ul className="flex flex-col" aria-label={`Shortlists for ${name}`}>
          {lists.map((list) => (
            <li key={list.id}>
              <label className="flex min-h-11 items-center gap-gap-sm text-body text-text-primary">
                <input
                  type="checkbox"
                  checked={list.included}
                  onChange={() => toggle(list)}
                  disabled={pending}
                  className="size-4 shrink-0"
                />
                <span className="min-w-0 [overflow-wrap:anywhere]">{list.name}</span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body text-text-secondary">
          No shortlists yet. Name one to keep {name} in it.
        </p>
      )}
      <form onSubmit={create} className="flex flex-col gap-2 border-t border-border pt-gap-sm">
        <label className="flex flex-col gap-2">
          <span className="text-label text-text-primary">New shortlist</span>
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            maxLength={80}
            placeholder="Frontend, Q1 hires"
          />
        </label>
        <Button type="submit" variant="heroSecondary" disabled={pending || !newName.trim()}>
          Create and add
        </Button>
      </form>
      {error ? (
        <p role="alert" className="text-small text-error">
          <span className="font-mono">!</span> {error}
        </p>
      ) : null}
    </div>
  )
}

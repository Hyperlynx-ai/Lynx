"use client"

import { Check, ListPlus } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react"

import { Button } from "@lynx/ui/components/button"
import { Input } from "@lynx/ui/components/input"

import { addToShortlist, createShortlist } from "@/lib/recruiter/profile-actions"

type List = { id: string; name: string }

const ERRORS: Record<string, string> = {
  shortlist_full: "That shortlist is full (200 people).",
  shortlist_limit: "Your company has 100 shortlists. Delete one first.",
  not_found: "This candidate can't be added any more.",
}

/**
 * "Add to shortlist" on a candidate card (6.3): a menu of the company's
 * shortlists; picking one adds the candidate without opening their profile
 * (no view used). "New shortlist" creates one with them in it.
 */
export function ShortlistMenu({
  candidateId,
  name,
  shortlists,
}: {
  candidateId: string
  name: string
  shortlists: List[]
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  // Lists made here show at once; the refresh brings them to the other cards.
  const [created, setCreated] = useState<List[]>([])
  const lists = [...created.filter((c) => !shortlists.some((s) => s.id === c.id)), ...shortlists]
  const [added, setAdded] = useState<Record<string, "added" | "exists">>({})
  const [error, setError] = useState<string | null>(null)
  const [newName, setNewName] = useState("")
  const [pending, start] = useTransition()
  const box = useRef<HTMLDivElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    // On click, not pointerdown: closing the menu can shorten the page, and
    // a page that moves between press and release loses the click (on
    // "View profile", say).
    const outside = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("click", outside)
    document.addEventListener("keydown", escape)
    return () => {
      document.removeEventListener("click", outside)
      document.removeEventListener("keydown", escape)
    }
  }, [open])

  function add(list: List) {
    setError(null)
    start(async () => {
      const result = await addToShortlist(list.id, candidateId)
      if (result.ok) setAdded((a) => ({ ...a, [list.id]: result.data.added ? "added" : "exists" }))
      else setError(ERRORS[result.error] ?? "That didn't work. Try again.")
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
        setCreated((c) => [{ id, name: listName }, ...c])
        setAdded((a) => ({ ...a, [id]: "added" }))
        setNewName("")
        router.refresh()
      } else setError(ERRORS[result.error] ?? "That didn't work. Try again.")
    })
  }

  return (
    <div ref={box} className="relative">
      <Button
        type="button"
        variant="ghostIcon"
        aria-label={`Add ${name} to a shortlist`}
        title="Add to a shortlist"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <ListPlus aria-hidden="true" className="size-4" />
      </Button>
      {open ? (
        <div
          id={menuId}
          className="absolute top-full right-0 z-20 mt-2 flex w-72 max-w-[calc(100vw-3rem)] origin-top-right animate-slide-up-fade flex-col gap-gap-sm border border-border bg-surface p-4 shadow-popover"
        >
          <p className="text-label text-text-primary">Add {name} to</p>
          {lists.length ? (
            <ul className="flex max-h-60 flex-col overflow-y-auto">
              {lists.map((list) => (
                <li key={list.id}>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => add(list)}
                    className="flex min-h-11 w-full items-center justify-between gap-gap-sm px-2 text-left text-body text-text-primary transition-colors duration-200 ease-standard hover:bg-neutral-tint disabled:opacity-50"
                  >
                    <span className="min-w-0 [overflow-wrap:anywhere]">{list.name}</span>
                    {added[list.id] ? (
                      <span className="flex shrink-0 items-center gap-1 text-small text-accent">
                        <Check aria-hidden="true" className="size-4" />
                        {added[list.id] === "added" ? "Added" : "Already in"}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-small text-text-secondary">
              No shortlists yet. Name the first one below.
            </p>
          )}
          <form onSubmit={create} className="flex flex-col gap-2 border-t border-border pt-gap-sm">
            <label className="flex flex-col gap-2">
              <span className="text-small text-text-secondary">New shortlist</span>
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
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

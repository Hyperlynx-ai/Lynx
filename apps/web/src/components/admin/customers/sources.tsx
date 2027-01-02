"use client"

import { useState, useTransition } from "react"

import { slugFrom, type SourceKind } from "@lynx/shared/customers"
import { Button } from "@lynx/ui/components/button"
import { Field } from "@lynx/ui/components/field"
import { Input } from "@lynx/ui/components/input"
import { Notice } from "@lynx/ui/components/notice"
import { Panel } from "@lynx/ui/components/panel"
import { Select } from "@lynx/ui/components/select"

import { addSource, setSourceActive } from "@/app/admin/customers/actions"
import { Switch } from "@/components/switch"
import { customerError } from "@/lib/customers/errors"

/** A source that is off takes no new customers; those it brought keep it. */
export function SourceSwitch(props: { id: string; name: string; isActive: boolean }) {
  const [failed, setFailed] = useState(false)
  const [pending, startTransition] = useTransition()
  return (
    <span className="flex items-center gap-3">
      <Switch
        checked={props.isActive}
        label={`${props.name} is in use`}
        disabled={pending}
        onClick={() =>
          startTransition(async () =>
            setFailed(!(await setSourceActive(props.id, !props.isActive)).ok)
          )
        }
      />
      {failed ? (
        <span role="alert" className="text-small text-error">
          Not saved
        </span>
      ) : null}
    </span>
  )
}

/** Adds a partner company, or a channel with its own short link. */
export function AddSource() {
  const [kind, setKind] = useState<SourceKind>("partner")
  const [name, setName] = useState("")
  /** Null: follows the name. */
  const [typed, setTyped] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const slug = typed ?? slugFrom(name)

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    startTransition(async () => {
      setError(null)
      setDone(null)
      const result = await addSource(
        kind === "partner" ? { kind, name: name.trim() } : { kind, name: name.trim(), slug }
      )
      if (!result.ok) return setError(customerError(result.error))
      setDone(`${name.trim()} was added.`)
      setName("")
      setTyped(null)
    })
  }

  return (
    <Panel aria-labelledby="add-source-heading">
      <form onSubmit={submit} className="flex flex-col items-start gap-gap-md">
        <h2 id="add-source-heading" className="text-heading text-text-primary">
          Add a source
        </h2>
        <div className="grid w-full gap-gap-md md:grid-cols-3">
          <Field htmlFor="source-kind" label="Kind">
            <Select
              id="source-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value === "channel" ? "channel" : "partner")}
            >
              <option value="partner">Partner company</option>
              <option value="channel">Our own channel</option>
            </Select>
          </Field>
          <Field htmlFor="source-name" label="Name">
            <Input
              id="source-name"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
            />
          </Field>
          {kind === "channel" ? (
            <Field
              htmlFor="source-slug"
              label="Short link"
              hint={`Small letters, numbers and dashes: /go/${slug || "name"}`}
            >
              <Input
                id="source-slug"
                required
                value={slug}
                onChange={(e) => setTyped(e.target.value)}
                pattern="[a-z0-9][a-z0-9\-]{1,39}"
                aria-describedby="source-slug-hint"
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
          ) : null}
        </div>
        <Button type="submit" variant="heroSecondary" disabled={pending}>
          {pending ? "Adding" : kind === "partner" ? "Add partner" : "Add channel"}
        </Button>
        {done ? <Notice tone="success">{done}</Notice> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
      </form>
    </Panel>
  )
}

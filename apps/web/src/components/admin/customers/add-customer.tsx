"use client"

import { useState, useTransition } from "react"

import { Button } from "@lynx/ui/components/button"
import { Field } from "@lynx/ui/components/field"
import { Input } from "@lynx/ui/components/input"
import { Notice } from "@lynx/ui/components/notice"
import { Select } from "@lynx/ui/components/select"

import { addCustomer } from "@/app/admin/customers/actions"
import type { Sources } from "@/lib/customers/api"
import { customerError } from "@/lib/customers/errors"

/** One customer who isn't in any list. */
export function AddCustomer({ sources, programmes }: Sources) {
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const text = (name: string) => String(data.get(name) ?? "").trim()
    startTransition(async () => {
      setError(null)
      setDone(null)
      const result = await addCustomer({
        programmeId: text("programme"),
        sourceId: text("source"),
        name: text("name"),
        email: text("email"),
        phone: text("phone"),
        paymentRef: text("paymentRef"),
        note: text("note"),
      })
      if (!result.ok) return setError(customerError(result.error))
      setDone(`${text("name") || text("email")} was added.`)
      form.reset()
    })
  }

  return (
    <details className="group border border-border">
      <summary className="cursor-pointer p-4 text-label text-text-primary marker:text-text-secondary">
        Add a customer by hand
      </summary>
      <form onSubmit={submit} className="flex flex-col items-start gap-gap-md p-4 pt-2">
        <div className="grid w-full gap-gap-md md:grid-cols-2 xl:grid-cols-3">
          <Field htmlFor="customer-programme" label="Programme">
            <Select id="customer-programme" name="programme" required>
              {programmes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field htmlFor="customer-source" label="Source">
            <Select id="customer-source" name="source" required defaultValue="">
              <option value="" disabled>
                Choose where they came from
              </option>
              {sources
                .filter((s) => s.isActive)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field htmlFor="customer-email" label="Email">
            <Input id="customer-email" name="email" type="email" required autoComplete="off" />
          </Field>
          <Field htmlFor="customer-name" label="Name">
            <Input id="customer-name" name="name" maxLength={200} autoComplete="off" />
          </Field>
          <Field htmlFor="customer-phone" label="Phone">
            <Input id="customer-phone" name="phone" type="tel" maxLength={30} autoComplete="off" />
          </Field>
          <Field htmlFor="customer-payment" label="Payment number">
            <Input id="customer-payment" name="paymentRef" maxLength={100} autoComplete="off" />
          </Field>
          <Field htmlFor="customer-note" label="Note" className="md:col-span-2 xl:col-span-3">
            <Input id="customer-note" name="note" maxLength={500} autoComplete="off" />
          </Field>
        </div>
        <Button type="submit" variant="heroSecondary" disabled={pending}>
          {pending ? "Adding" : "Add customer"}
        </Button>
        {done ? <Notice tone="success">{done}</Notice> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
      </form>
    </details>
  )
}

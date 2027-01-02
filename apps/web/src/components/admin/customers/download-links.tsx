"use client"

import { useState, useTransition } from "react"

import { Button } from "@lynx/ui/components/button"
import { Field } from "@lynx/ui/components/field"
import { Notice } from "@lynx/ui/components/notice"
import { Panel } from "@lynx/ui/components/panel"
import { Select } from "@lynx/ui/components/select"

import { linkShared, waitingLinks } from "@/app/admin/customers/actions"
import { customerError } from "@/lib/customers/errors"
import { linksCsv } from "@/lib/customers/links-csv"

/** A file with everyone's personal link, until the website sends them itself. */
export function DownloadLinks() {
  const [who, setWho] = useState<"not-sent" | "all">("not-sent")
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const download = () =>
    startTransition(async () => {
      setDone(null)
      setError(null)
      const result = await waitingLinks(who)
      if (!result.ok) return setError(customerError(result.error))
      const { customers } = result.data
      if (!customers.length) return setDone("Nobody is waiting for a link.")
      const url = URL.createObjectURL(
        new Blob([linksCsv(customers)], { type: "text/csv;charset=utf-8" })
      )
      const link = document.createElement("a")
      link.href = url
      link.download = `personal-links-${new Date().toISOString().slice(0, 10)}.csv`
      link.click()
      URL.revokeObjectURL(url)
      await linkShared(customers.map((c) => c.id))
      setDone(
        `${customers.length.toLocaleString("en")} ${customers.length === 1 ? "link" : "links"} downloaded. Delete the file when they are sent: each link opens one customer's place.`
      )
    })

  return (
    <Panel className="flex flex-col items-start gap-gap-sm" aria-labelledby="links-heading">
      <h2 id="links-heading" className="text-heading text-text-primary">
        Send the personal links
      </h2>
      <p className="max-w-3xl text-body text-text-secondary">
        The website can&apos;t email customers yet. Download their names, email addresses, phone
        numbers and links, and send each person their own link.
      </p>
      <div className="flex w-full flex-col gap-gap-sm md:flex-row md:items-end">
        <Field htmlFor="links-who" label="Who" className="md:w-80">
          <Select
            id="links-who"
            value={who}
            onChange={(e) => setWho(e.target.value === "all" ? "all" : "not-sent")}
          >
            <option value="not-sent">Customers without a link yet</option>
            <option value="all">Everyone who hasn&apos;t joined</option>
          </Select>
        </Field>
        <Button variant="heroSecondary" disabled={pending} onClick={download}>
          {pending ? "Preparing" : "Download links"}
        </Button>
      </div>
      {done ? <Notice tone="success">{done}</Notice> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </Panel>
  )
}

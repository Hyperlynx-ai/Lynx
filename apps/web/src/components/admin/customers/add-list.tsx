"use client"

import Link from "next/link"
import { useState, useTransition } from "react"

import {
  guessColumns,
  LIST_FIELD_LABELS,
  LIST_FIELDS,
  ListColumns,
  MAX_LIST_ROWS,
  type ImportCounts,
  type ListCell,
  type ListField,
  type ListKind,
} from "@lynx/shared/customers"
import { Button } from "@lynx/ui/components/button"
import { Checkbox } from "@lynx/ui/components/checkbox"
import { Field } from "@lynx/ui/components/field"
import { Input } from "@lynx/ui/components/input"
import { Notice } from "@lynx/ui/components/notice"
import { Panel } from "@lynx/ui/components/panel"
import { Select } from "@lynx/ui/components/select"

import { addSheet, addUpload, lookAtSheet } from "@/app/admin/customers/actions"
import { CopyButton } from "@/components/copy-button"
import type { Sources } from "@/lib/customers/api"
import { customerError } from "@/lib/customers/errors"
import { readListFile, type FileSheet } from "@/lib/customers/read-file"

type Props = Sources & { sheetsAccount: string | null }
/** What was opened: a Google Sheet, or a file whose rows we hold. */
type Opened = { title: string; sheetId: string | null; tabs: FileSheet[] }
type Columns = Partial<Record<ListField, string>>

const text = (cell: ListCell | undefined) =>
  cell === null || cell === undefined ? "" : String(cell).replace(/\s+/g, " ").trim()
const headersOf = (tab: FileSheet | undefined) => [
  ...new Set((tab?.rows[0] ?? []).map(text).filter(Boolean)),
]
const number = (n: number) => n.toLocaleString("en")
const people = (n: number) => `${number(n)} ${n === 1 ? "customer" : "customers"}`

/** Adds a partner's list: open it, match its columns, see what would happen, say yes. */
export function AddList({ sources, programmes, sheetsAccount }: Props) {
  const partners = sources.filter((s) => s.kind === "partner" && s.isActive)
  const [kind, setKind] = useState<ListKind>("google_sheet")
  const [sourceId, setSourceId] = useState(partners.length === 1 ? partners[0]!.id : "")
  const [programmeId, setProgrammeId] = useState(programmes[0]?.id ?? "")
  const [url, setUrl] = useState("")
  const [opened, setOpened] = useState<Opened | null>(null)
  const [tabName, setTabName] = useState("")
  const [columns, setColumns] = useState<Columns>({})
  const [preview, setPreview] = useState<ImportCounts | null>(null)
  const [paid, setPaid] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const partner = partners.find((s) => s.id === sourceId)?.name ?? "the partner"
  const programme = programmes.find((p) => p.id === programmeId)?.name ?? "the programme"
  const tab = opened?.tabs.find((t) => t.name === tabName)
  const headers = headersOf(tab)

  const reset = () => {
    setOpened(null)
    setPreview(null)
    setPaid(false)
    setError(null)
  }
  const show = (next: Opened) => {
    const first = next.tabs.find((t) => guessColumns(headersOf(t)).email) ?? next.tabs[0]
    setOpened(next)
    chooseTab(first)
  }
  const chooseTab = (next: FileSheet | undefined) => {
    setTabName(next?.name ?? "")
    setColumns(guessColumns(headersOf(next)))
    setPreview(null)
  }

  const openSheet = (event: React.FormEvent) => {
    event.preventDefault()
    startTransition(async () => {
      reset()
      setDone(null)
      const result = await lookAtSheet(url)
      if (!result.ok) return setError(customerError(result.error))
      const { sheetId, title, tabs } = result.data
      if (!tabs.some((t) => headersOf(t).length)) return setError("The sheet is empty.")
      show({ sheetId, title, tabs })
    })
  }
  const openFile = (file: File | undefined) =>
    startTransition(async () => {
      reset()
      setDone(null)
      if (!file) return
      try {
        const tabs = await readListFile(file)
        if (!tabs.length) return setError("The file has no rows.")
        if (tabs.some((t) => t.rows.length > MAX_LIST_ROWS + 1)) {
          return setError(customerError("too_many_rows"))
        }
        show({ sheetId: null, title: file.name, tabs })
      } catch {
        setError("The file couldn't be read. Save it as Excel (.xlsx) or CSV and try again.")
      }
    })

  /** Sends the chosen columns only: the rest of a partner's file stays in the browser. */
  const send = async (dryRun: boolean) => {
    const chosen = ListColumns.parse(columns)
    const list = { programmeId, sourceId, columns: chosen, dryRun }
    if (opened!.sheetId) {
      const name = `${opened!.title} · ${tabName}`.slice(0, 120)
      return addSheet({ ...list, sheetId: opened!.sheetId, tab: tabName, name })
    }
    const wanted = Object.values(chosen)
    const keep = (tab!.rows[0] ?? []).flatMap((h, i) => (wanted.includes(text(h)) ? [i] : []))
    return addUpload({
      ...list,
      table: tab!.rows.map((row) => keep.map((i) => row[i] ?? null)),
    })
  }
  const check = (event: React.FormEvent) => {
    event.preventDefault()
    startTransition(async () => {
      setError(null)
      const result = await send(true)
      if (!result.ok) return setError(customerError(result.error))
      setPaid(false)
      setPreview(result.data.counts)
    })
  }
  const add = () =>
    startTransition(async () => {
      setError(null)
      const sheet = Boolean(opened!.sheetId)
      const result = await send(false)
      if (!result.ok) return setError(customerError(result.error))
      const added = `${people(result.data.counts.added)} added to the ${programme}.`
      setDone(sheet ? `${added} From now on the sheet is read several times a day.` : added)
      setUrl("")
      reset()
    })

  if (!partners.length) {
    return (
      <Panel className="flex flex-col items-start gap-gap-sm">
        <h2 className="text-heading text-text-primary">Add a list</h2>
        <p className="text-body text-text-secondary">
          First add the partner company the list comes from, so that each customer has the right
          source.
        </p>
        <Button asChild variant="heroSecondary">
          <Link href="/admin/customers/sources">Add a partner</Link>
        </Button>
      </Panel>
    )
  }

  return (
    <Panel className="flex flex-col gap-gap-md" aria-labelledby="add-list-heading">
      <div className="flex flex-col gap-2">
        <h2 id="add-list-heading" className="text-heading text-text-primary">
          Add a list
        </h2>
        <p className="max-w-3xl text-body text-text-secondary">
          A Google Sheet is read several times a day. A file is read once; upload the newer one when
          the partner sends it, and only new customers are added.
        </p>
      </div>

      <div className="grid gap-gap-md lg:grid-cols-3">
        <Field htmlFor="list-partner" label="Partner">
          <Select
            id="list-partner"
            value={sourceId}
            onChange={(e) => {
              setSourceId(e.target.value)
              setPreview(null)
            }}
          >
            <option value="" disabled>
              Choose the partner
            </option>
            {partners.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field htmlFor="list-programme" label="What they paid for">
          <Select
            id="list-programme"
            value={programmeId}
            onChange={(e) => {
              setProgrammeId(e.target.value)
              setPreview(null)
            }}
          >
            {programmes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field htmlFor="list-kind" label="The list is">
          <Select
            id="list-kind"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value === "upload" ? "upload" : "google_sheet")
              reset()
            }}
          >
            <option value="google_sheet">A Google Sheet</option>
            <option value="upload">An Excel or CSV file</option>
          </Select>
        </Field>
      </div>

      {kind === "upload" ? (
        <Field
          htmlFor="list-file"
          label="File"
          hint="Excel (.xlsx) or CSV, with the headers first."
        >
          <Input
            id="list-file"
            type="file"
            accept=".xlsx,.csv,.tsv"
            className="py-2 file:mr-4 file:cursor-pointer file:border-0 file:bg-transparent file:text-label file:text-text-primary"
            disabled={pending || !sourceId}
            onChange={(e) => openFile(e.target.files?.[0])}
          />
        </Field>
      ) : (
        <form onSubmit={openSheet} className="flex flex-col gap-gap-md">
          {sheetsAccount ? (
            <div className="flex flex-col gap-2">
              <p className="text-body text-text-secondary">
                Ask the sheet&apos;s owner to share it with this address as a viewer:
              </p>
              <div className="flex flex-col items-start gap-gap-sm bg-neutral-tint p-3 md:flex-row md:items-center md:justify-between">
                <code className="font-mono text-mono [overflow-wrap:anywhere] text-text-primary">
                  {sheetsAccount}
                </code>
                <CopyButton text={sheetsAccount} label="Copy address" />
              </div>
            </div>
          ) : (
            <Notice title="Only sheets that open for anyone with the link">
              Our Google account isn&apos;t set up yet, so the sheet&apos;s owner has to choose
              &quot;Anyone with the link&quot; as a viewer. Everyone who gets that link can then see
              the customers&apos; contact details, so don&apos;t pass it on.
            </Notice>
          )}
          <div className="flex flex-col gap-gap-sm md:flex-row md:items-end">
            <Field htmlFor="list-url" label="Link to the sheet" className="flex-1">
              <Input
                id="list-url"
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/…"
                autoComplete="off"
              />
            </Field>
            <Button type="submit" variant="heroSecondary" disabled={pending || !sourceId}>
              {pending && !opened ? "Opening" : "Open sheet"}
            </Button>
          </div>
        </form>
      )}

      {opened && tab ? (
        <form
          onSubmit={check}
          className="flex flex-col items-start gap-gap-md border-t border-border pt-gap-md"
        >
          <div className="flex flex-col gap-1">
            <h3 className="text-label [overflow-wrap:anywhere] text-text-primary">
              {opened.title}
            </h3>
            <p className="text-body text-text-secondary">
              Check which column holds what. Under each one is its first value.
            </p>
          </div>
          {opened.tabs.length > 1 ? (
            <Field htmlFor="list-tab" label="Tab" className="w-full md:w-80">
              <Select
                id="list-tab"
                value={tabName}
                onChange={(e) => chooseTab(opened.tabs.find((t) => t.name === e.target.value))}
              >
                {opened.tabs.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <div className="grid w-full gap-gap-md md:grid-cols-2 xl:grid-cols-5">
            {LIST_FIELDS.map((field) => {
              const header = columns[field] ?? ""
              const at = (tab.rows[0] ?? []).findIndex((h) => text(h) === header)
              const example = header
                ? tab.rows
                    .slice(1)
                    .map((row) => text(row[at]))
                    .find(Boolean)
                : undefined
              return (
                <Field
                  key={field}
                  htmlFor={`list-column-${field}`}
                  label={LIST_FIELD_LABELS[field]}
                >
                  <Select
                    id={`list-column-${field}`}
                    required={field === "email"}
                    value={header}
                    onChange={(e) => {
                      setColumns({ ...columns, [field]: e.target.value || undefined })
                      setPreview(null)
                    }}
                  >
                    <option value="" disabled={field === "email"}>
                      {field === "email" ? "Choose the column" : "Not in the list"}
                    </option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </Select>
                  {example ? (
                    <p className="text-small [overflow-wrap:anywhere] text-text-secondary">
                      {example.slice(0, 80)}
                    </p>
                  ) : null}
                </Field>
              )
            })}
          </div>
          {!preview ? (
            <Button type="submit" variant="heroSecondary" disabled={pending || !sourceId}>
              {pending ? "Checking" : "Check the list"}
            </Button>
          ) : null}
        </form>
      ) : null}

      {preview ? (
        <div
          role="status"
          className="flex flex-col items-start gap-gap-sm border-t border-border pt-gap-md"
        >
          <h3 className="text-label text-text-primary">What adding it does</h3>
          <ul className="flex flex-col gap-1 text-body text-text-secondary">
            <li>
              <span className="text-text-primary">
                {people(preview.added)} from {partner}
              </span>{" "}
              {preview.added === 1 ? "gets" : "get"} a place in the {programme}.
            </li>
            {preview.unchanged + preview.updated > 0 ? (
              <li>{people(preview.unchanged + preview.updated)} came from this list before.</li>
            ) : null}
            {preview.duplicates > 0 ? (
              <li>
                {number(preview.duplicates)}{" "}
                {preview.duplicates === 1 ? "row repeats" : "rows repeat"} someone who already has a
                place. You&apos;ll see them under &quot;Rows to check&quot;.
              </li>
            ) : null}
            {preview.problems > 0 ? (
              <li>
                {number(preview.problems)} {preview.problems === 1 ? "row" : "rows"} can&apos;t be
                added as written. You&apos;ll see why under &quot;Rows to check&quot;.
              </li>
            ) : null}
          </ul>
          <Checkbox
            label={`Everyone in this list has paid for the ${programme}`}
            description="A list for anything else, such as a webinar, must not be added here."
            checked={paid}
            onChange={(e) => setPaid(e.target.checked)}
          />
          <Button disabled={pending || !paid} onClick={add} className="mt-2">
            {pending ? "Adding" : preview.added ? `Add ${people(preview.added)}` : "Add the list"}
          </Button>
        </div>
      ) : null}

      {done ? (
        <Notice tone="success" title={done}>
          <Link href="/admin/customers" className="text-text-primary hover:text-text-secondary">
            See the customers
          </Link>
        </Notice>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </Panel>
  )
}

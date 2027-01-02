"use server"

import { revalidatePath } from "next/cache"

import type { ImportCounts, ListCell, ListColumns } from "@lynx/shared/customers"

import { apiFetchAsUser } from "@/lib/api/server"
import type { SheetLook } from "@/lib/customers/api"
import type { LinkRow } from "@/lib/customers/links-csv"

export type Result<T = unknown> = { ok: true; data: T } | { ok: false; error: string }

async function call<T>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown
): Promise<Result<T>> {
  const res = await apiFetchAsUser(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok || !data) return { ok: false, error: data?.error ?? `http_${res.status}` }
  return { ok: true, data }
}

/** The same, for what changes something the admin pages show. */
async function change<T>(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown) {
  const result = await call<T>(method, path, body)
  if (result.ok) revalidatePath("/admin/customers", "layout")
  return result
}

const id = encodeURIComponent

export type CustomerAction = "cancel" | "restore" | "new-link" | "erase"
export async function actOnCustomer(customer: string, action: CustomerAction) {
  return change("POST", `/admin/customers/${id(customer)}/${action}`)
}

export async function addCustomer(customer: {
  programmeId: string
  sourceId: string
  name: string
  email: string
  phone: string
  paymentRef: string
  note: string
}) {
  return change("POST", "/admin/customers", customer)
}

/** The customer's intake form (9.3). */
export async function askCustomer(customer: string, question: string) {
  return change("POST", `/admin/customers/${id(customer)}/questions`, { question })
}

export async function takeQuestionBack(customer: string, question: string) {
  return change("DELETE", `/admin/customers/${id(customer)}/questions/${id(question)}`)
}

export async function reopenIntake(customer: string) {
  return change("POST", `/admin/customers/${id(customer)}/reopen`)
}

/** A new draft of one of their results (9.4): written on the next nightly run. */
export async function writeAgain(customer: string, item: string) {
  return change("POST", `/admin/customers/${id(customer)}/results/${id(item)}/again`)
}

export async function linkShared(ids: string[]) {
  return change("POST", "/admin/customers/links/shared", { ids })
}

/** Names, addresses and personal links, for a file. */
export async function waitingLinks(who: "not-sent" | "all") {
  return call<{ customers: (LinkRow & { id: string })[] }>(
    "GET",
    `/admin/customers/links?who=${who}`
  )
}

export async function lookAtSheet(url: string) {
  return call<SheetLook>("POST", "/admin/customers/sheets/look", { url })
}

type NewList = { programmeId: string; sourceId: string; columns: ListColumns; dryRun: boolean }

export async function addSheet(
  list: NewList & { sheetId: string; tab: string; name: string }
): Promise<Result<{ counts: ImportCounts }>> {
  return (list.dryRun ? call : change)<{ counts: ImportCounts }>(
    "POST",
    "/admin/customers/sheets",
    list
  )
}

export async function addUpload(
  list: NewList & { table: ListCell[][] }
): Promise<Result<{ counts: ImportCounts }>> {
  return (list.dryRun ? call : change)<{ counts: ImportCounts }>(
    "POST",
    "/admin/customers/uploads",
    list
  )
}

export async function readListNow(list: string) {
  return change<{ counts: ImportCounts }>("POST", `/admin/customers/lists/${id(list)}/read`)
}

export async function setListActive(list: string, isActive: boolean) {
  return change("PATCH", `/admin/customers/lists/${id(list)}`, { isActive })
}

export async function dismissRow(list: string, key: string) {
  return change("POST", `/admin/customers/lists/${id(list)}/dismiss`, { key })
}

export async function addSource(
  source: { kind: "partner"; name: string } | { kind: "channel"; name: string; slug: string }
) {
  return change<{ id: string }>("POST", "/admin/customers/sources", source)
}

export async function setSourceActive(source: string, isActive: boolean) {
  return change("PATCH", `/admin/customers/sources/${id(source)}`, { isActive })
}

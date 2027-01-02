import { cache } from "react"

import type { paths } from "@lynx/types/api"

import { apiFetchAsUser } from "@/lib/api/server"

type Answer<P extends keyof paths, M extends "get" | "post"> = paths[P] extends {
  [K in M]: { responses: { 200: { content: { "application/json": infer T } } } }
}
  ? T
  : never

export type CustomersPage = Answer<"/admin/customers", "get">
export type Customer = CustomersPage["customers"][number]
export type Sources = Answer<"/admin/customers/sources", "get">
export type Source = Sources["sources"][number]
export type Lists = Answer<"/admin/customers/lists", "get">
export type CustomerList = Lists["lists"][number]
export type AttentionItem = Lists["attention"][number]
export type SheetLook = Answer<"/admin/customers/sheets/look", "post">
export type Membership = Answer<"/me/programmes", "get">["programmes"][number]
export type LinkState = Answer<"/customers/link", "post">

/** One of the admin pages' data, or the status it failed with. */
export async function load<T>(path: string): Promise<{ data: T | null; status: number }> {
  const res = await apiFetchAsUser(path)
  return { data: res.ok ? ((await res.json()) as T) : null, status: res.status }
}

/** The programmes the signed-in candidate has joined (none when that can't be read). */
export const getMemberships = cache(async (): Promise<Membership[]> => {
  const { data } = await load<{ programmes: Membership[] }>("/me/programmes")
  return data?.programmes ?? []
})

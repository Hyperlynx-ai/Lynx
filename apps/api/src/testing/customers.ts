/**
 * In-memory customers for API tests. Mirrors what the routes rely on in
 * supabase/migrations/*_customers.sql: one place per address and payment, and
 * the rules for opening a personal link. The import's finer points are tested in
 * supabase/tests/database/customers.test.sql. Never imported by app code.
 */
import {
  CustomerError,
  type CustomerRow,
  type CustomerStore,
  type ListRow,
  type SourceRow,
} from "../modules/customers/store.js"
import type { CleanRow } from "../modules/customers/rows.js"

export const PARTNER = "cc000000-0000-4000-8000-0000000000a1"
export const INSTAGRAM = "cc000000-0000-4000-8000-0000000000b1"

export function memoryCustomers() {
  const customers: (CustomerRow & { user_id: string | null })[] = []
  const lists: ListRow[] = []
  const rows = new Map<string, CleanRow[]>()
  const dismissed: string[] = []
  const cameFrom = new Map<string, string>()
  const source = (id: string, kind: SourceRow["kind"], name: string, slug: string | null) => ({
    ...{ id, kind, name, slug, is_active: true },
    ...{ open: 0, joined: 0, cancelled: 0, visits: 0, accounts: 0 },
  })
  const sources: SourceRow[] = [
    source(PARTNER, "partner", "Sample Partner", null),
    source(INSTAGRAM, "channel", "Instagram", "instagram"),
  ]
  let n = 0
  const uuid = () => `00000000-0000-4000-a000-${String(++n).padStart(12, "0")}`
  const now = () => new Date(Date.UTC(2027, 0, 2, 0, 0, n++)).toISOString()
  const find = (id: string) => customers.find((c) => c.id === id)
  const taken = (email: string | null) =>
    customers.some((c) => c.email === email && c.status !== "cancelled")

  function add(c: Partial<CustomerRow>) {
    const row = {
      ...{ id: uuid(), programme_id: "core-dubai", source_id: PARTNER, status: "open" as const },
      ...{ name: null, email: null, phone: null, payment_ref: null, paid_at: null, note: null },
      ...{ link_version: 1, link_shared_at: null, joined_at: null, created_at: now() },
      intake: null,
      user_id: null,
      ...c,
    }
    customers.push(row)
    return row
  }

  const store: CustomerStore = {
    programmes: async () => [
      { id: "core-dubai", name: "Core Program: Dubai", country: "AE", is_active: true },
    ],
    sources: async () => sources,
    async createSource({ kind, name, slug }) {
      if (sources.some((s) => s.name === name)) throw new CustomerError("name_taken")
      const id = uuid()
      sources.push(source(id, kind, name, slug))
      return id
    },
    async setSourceActive(id, active) {
      const found = sources.find((s) => s.id === id)
      if (found) found.is_active = active
      return Boolean(found)
    },
    lists: async () => lists,
    async setListActive(id, active) {
      const found = lists.find((l) => l.id === id)
      if (found) found.is_active = active
      return Boolean(found)
    },
    async importRows(list, incoming, dryRun) {
      let id = typeof list === "string" ? list : ""
      if (typeof list !== "string" && !dryRun) {
        const { created_by: _, ...fields } = list
        id = uuid()
        const read = { is_active: true, last_read_at: now(), last_status: "ok" as const }
        lists.push({ ...fields, ...read, id, last_error: null })
      }
      const counts = { added: 0, updated: 0, unchanged: 0, duplicates: 0, problems: 0, missing: 0 }
      const seen = new Set<string | null>()
      for (const row of incoming) {
        if (row.blocked) counts.problems += 1
        else if (taken(row.email) || seen.has(row.email)) counts.duplicates += 1
        else {
          counts.added += 1
          seen.add(row.email)
          if (!dryRun) {
            const { name, email, phone, payment_ref, paid_at } = row
            add({ name, email, phone, payment_ref, paid_at })
          }
        }
      }
      if (!dryRun) rows.set(id, incoming)
      return counts
    },
    async listFailed(id, error) {
      Object.assign(
        lists.find((l) => l.id === id)!,
        { last_status: "failed", last_error: error }
      )
    },
    async attention() {
      const all = [...rows].flatMap(([list_id, list]) =>
        list
          .filter((r) => r.problems.length && !dismissed.includes(r.key))
          .map((r) => ({
            ...{ list_id, row_key: r.key, line: r.line, problems: r.problems },
            status: r.blocked ? ("problem" as const) : ("added" as const),
            details: r.email ? { email: r.email } : {},
            missing_since: null,
            customer: null,
          }))
      )
      return { rows: all, total: all.length }
    },
    async dismiss(listId, key) {
      const known = rows.get(listId)?.some((r) => r.key === key) ?? false
      if (known) dismissed.push(key)
      return known
    },
    async customers({ status, sourceId, search }, from, size) {
      const found = customers
        .filter((c) => !status || c.status === status)
        .filter((c) => !sourceId || c.source_id === sourceId)
        .filter((c) => !search || `${c.name} ${c.email}`.includes(search))
        .reverse()
      return { rows: found.slice(from, from + size), total: found.length }
    },
    async statusCounts() {
      const count = (status: string) => customers.filter((c) => c.status === status).length
      return { open: count("open"), joined: count("joined"), cancelled: count("cancelled") }
    },
    waiting: async (onlyNotSent) =>
      customers.filter((c) => c.status === "open" && !(onlyNotSent && c.link_shared_at)),
    async createCustomer({ created_by: _, ...customer }) {
      if (taken(customer.email)) throw new CustomerError("already_a_customer")
      return add(customer)
    },
    customer: async (id) => find(id) ?? null,
    async cancel(id) {
      const row = find(id)
      if (!row || row.status === "cancelled") return false
      row.status = "cancelled"
      return true
    },
    async restore(id) {
      const row = find(id)
      if (row?.status !== "cancelled" || !row.email) return false
      if (taken(row.email)) throw new CustomerError("already_a_customer")
      row.status = row.user_id ? "joined" : "open"
      return true
    },
    async renewLink({ id }) {
      const row = find(id)
      if (row?.status !== "open") return false
      row.link_version += 1
      row.link_shared_at = null
      return true
    },
    async markShared(ids) {
      for (const id of ids) find(id)!.link_shared_at = now()
    },
    async erase(id) {
      const row = find(id)
      if (!row?.email) return false
      Object.assign(row, { status: "cancelled", name: null, email: null, phone: null, note: null })
      row.user_id = null
      return true
    },
    async join(id, version, userId) {
      const row = find(id)
      if (!row || row.link_version !== version) return "invalid"
      if (row.status === "cancelled") return "ended"
      if (row.status === "joined") return row.user_id === userId ? "joined" : "used"
      if (customers.some((c) => c.user_id === userId && c.status === "joined")) return "already_in"
      Object.assign(row, { status: "joined", user_id: userId, joined_at: now() })
      return "joined"
    },
    memberships: async (userId) =>
      customers
        .filter((c) => c.user_id === userId && c.status === "joined")
        .map((c) => ({
          ...{ programme_id: c.programme_id, name: "Core Program: Dubai", country: "AE" },
          joined_at: c.joined_at!,
        })),
    exportFor: async (userId) => ({
      places: customers.filter((c) => c.user_id === userId),
      cameFrom: cameFrom.get(userId) ?? null,
    }),
    async visit(slug) {
      const found = sources.find((s) => s.slug === slug && s.is_active)
      if (found) found.visits += 1
      return Boolean(found)
    },
    async cameFrom(userId, slug) {
      const found = sources.find((s) => s.slug === slug)
      if (found && !cameFrom.has(userId)) cameFrom.set(userId, found.name)
    },
  }
  return { store, customers, lists, sources, cameFrom }
}

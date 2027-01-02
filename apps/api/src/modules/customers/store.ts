import type { SupabaseClient } from "@supabase/supabase-js"

import type {
  CustomerStatus,
  ImportCounts,
  ListColumns,
  ListKind,
  RowProblem,
  SourceKind,
} from "../../shared/customers.js"
import type { CleanRow } from "./rows.js"

/** Rows of supabase/migrations/*_customers.sql. */
export type ProgrammeRow = { id: string; name: string; country: string; is_active: boolean }

export type SourceRow = {
  id: string
  kind: SourceKind
  name: string
  slug: string | null
  is_active: boolean
  open: number
  joined: number
  cancelled: number
  visits: number
  accounts: number
}

export type ListRow = {
  id: string
  source_id: string
  programme_id: string
  kind: ListKind
  name: string
  sheet_id: string | null
  sheet_tab: string | null
  columns: ListColumns
  is_active: boolean
  last_read_at: string | null
  last_status: "ok" | "failed" | null
  last_error: string | null
}

export type NewList = Pick<ListRow, "source_id" | "programme_id" | "kind" | "name" | "columns"> & {
  sheet_id: string | null
  sheet_tab: string | null
  created_by: string
}

export type CustomerRow = {
  id: string
  programme_id: string
  source_id: string
  status: CustomerStatus
  name: string | null
  email: string | null
  phone: string | null
  payment_ref: string | null
  paid_at: string | null
  note: string | null
  link_version: number
  link_shared_at: string | null
  joined_at: string | null
  created_at: string
  /** Their intake form (9.3), once they have started it. */
  intake: { status: "draft" | "submitted"; due_at: string | null; paused_at: string | null } | null
}

export type NewCustomer = Pick<
  CustomerRow,
  "programme_id" | "source_id" | "name" | "email" | "phone" | "payment_ref" | "note"
> & { created_by: string }

/** A row of a list that an admin should look at. */
export type AttentionRow = {
  list_id: string
  row_key: string
  line: number
  status: "added" | "duplicate" | "problem"
  problems: RowProblem[]
  details: {
    name?: string
    email?: string
    phone?: string
    paymentRef?: string
    paidAt?: string
  } | null
  missing_since: string | null
  /** The customer it became, or whose place it repeats. */
  customer: { name: string | null; email: string | null } | null
}

export type CustomerFilter = {
  status?: CustomerStatus
  sourceId?: string
  /** Part of a name, email address, phone or payment number. */
  search?: string
}

export type MembershipRow = {
  programme_id: string
  name: string
  country: string
  joined_at: string
}

/** What opening a personal link came to. */
export type JoinResult = "joined" | "used" | "ended" | "invalid" | "already_in"

export type CustomerErrorCode =
  | "already_a_customer"
  | "payment_already_used"
  | "name_taken"
  | "slug_taken"
  | "sheet_already_added"

/** Refused because it exists already. */
export class CustomerError extends Error {
  constructor(readonly code: CustomerErrorCode) {
    super(code)
  }
}

/**
 * Customers, their sources and partners' lists. Uses the service role: nobody
 * else may touch these tables, so routes check for an admin first (or a signed
 * link).
 */
export interface CustomerStore {
  programmes(): Promise<ProgrammeRow[]>
  sources(): Promise<SourceRow[]>
  /** Throws CustomerError("name_taken" | "slug_taken"). */
  createSource(source: {
    kind: SourceKind
    name: string
    slug: string | null
    created_by: string
  }): Promise<string>
  setSourceActive(id: string, active: boolean): Promise<boolean>
  lists(): Promise<ListRow[]>
  setListActive(id: string, active: boolean): Promise<boolean>
  /**
   * Takes in a list's rows; `list` is its id, or what to create. In a dry run
   * nothing is kept. Throws CustomerError("sheet_already_added").
   */
  importRows(list: string | NewList, rows: CleanRow[], dryRun: boolean): Promise<ImportCounts>
  listFailed(id: string, error: string): Promise<void>
  /** Rows to look at, newest list lines first, and how many there are in all. */
  attention(limit: number): Promise<{ rows: AttentionRow[]; total: number }>
  dismiss(listId: string, key: string): Promise<boolean>
  customers(
    filter: CustomerFilter,
    from: number,
    size: number
  ): Promise<{ rows: CustomerRow[]; total: number }>
  statusCounts(): Promise<Record<CustomerStatus, number>>
  /** Everyone who hasn't joined, for a file with their links. */
  waiting(onlyNotSent: boolean): Promise<CustomerRow[]>
  /** Throws CustomerError("already_a_customer" | "payment_already_used"). */
  createCustomer(customer: NewCustomer): Promise<CustomerRow>
  customer(id: string): Promise<CustomerRow | null>
  cancel(id: string): Promise<boolean>
  /** Gives a cancelled place back. Throws CustomerError("already_a_customer"). */
  restore(id: string): Promise<boolean>
  /** Makes the customer's link useless and gives the place a new one. */
  renewLink(row: CustomerRow): Promise<boolean>
  markShared(ids: string[]): Promise<void>
  /** Removes the person's details for good; an open place is cancelled. */
  erase(id: string): Promise<boolean>
  join(id: string, version: number, userId: string): Promise<JoinResult>
  memberships(userId: string): Promise<MembershipRow[]>
  /** What we hold about a customer with an account, for their data export. */
  exportFor(userId: string): Promise<{ places: CustomerRow[]; cameFrom: string | null }>
  /** Counts a visit through a channel's short link; false if there is no such link. */
  visit(slug: string): Promise<boolean>
  /** Keeps the first channel an account came through. */
  cameFrom(userId: string, slug: string): Promise<void>
}

const LIST_COLUMNS =
  "id, source_id, programme_id, kind, name, sheet_id, sheet_tab, columns, is_active," +
  " last_read_at, last_status, last_error"
const CUSTOMER_COLUMNS =
  "id, programme_id, source_id, status, name, email, phone, payment_ref, paid_at, note," +
  " link_version, link_shared_at, joined_at, created_at," +
  " intake:intakes (status, due_at, paused_at)"
/** PostgREST answers at most this many rows at once. */
const PAGE = 1000

const UNIQUE: Record<string, CustomerErrorCode> = {
  enrolments_email: "already_a_customer",
  enrolments_user: "already_a_customer",
  enrolments_payment: "payment_already_used",
  customer_sources_name: "name_taken",
  customer_sources_slug_key: "slug_taken",
  customer_lists_one_sheet: "sheet_already_added",
}

/** A unique index said no: names which one; rethrows anything else. */
function refusal(error: { code?: string; message?: string }): never {
  if (error.code === "23505") {
    const index = /unique constraint "([^"]+)"/.exec(error.message ?? "")?.[1]
    const code = index ? UNIQUE[index] : undefined
    if (code) throw new CustomerError(code)
  }
  throw error
}

export function createSupabaseCustomerStore(db: SupabaseClient): CustomerStore {
  const changed = async (
    query: PromiseLike<{
      data: unknown[] | null
      error: { code?: string; message?: string } | null
    }>
  ) => {
    const { data, error } = await query
    if (error) refusal(error)
    return (data ?? []).length > 0
  }
  const places = () => db.from("enrolments")

  return {
    async programmes() {
      const { data, error } = await db
        .from("programmes")
        .select("id, name, country, is_active")
        .order("name")
      if (error) throw error
      return data as ProgrammeRow[]
    },
    async sources() {
      const [list, totals] = await Promise.all([
        db.from("customer_sources").select("id, kind, name, slug, is_active").order("name"),
        db.rpc("customer_source_totals"),
      ])
      if (list.error) throw list.error
      if (totals.error) throw totals.error
      type Totals = Pick<SourceRow, "open" | "joined" | "cancelled" | "visits" | "accounts">
      const of = new Map(
        (totals.data as (Totals & { source_id: string })[]).map(({ source_id, ...t }) => [
          source_id,
          t,
        ])
      )
      const none: Totals = { open: 0, joined: 0, cancelled: 0, visits: 0, accounts: 0 }
      return (list.data as Omit<SourceRow, keyof Totals>[]).map((s) => ({
        ...s,
        ...(of.get(s.id) ?? none),
      }))
    },
    async createSource(source) {
      const { data, error } = await db.from("customer_sources").insert(source).select("id").single()
      if (error) refusal(error)
      return String(data.id)
    },
    setSourceActive: (id, active) =>
      changed(db.from("customer_sources").update({ is_active: active }).eq("id", id).select("id")),
    async lists() {
      const { data, error } = await db
        .from("customer_lists")
        .select(LIST_COLUMNS)
        .order("created_at")
      if (error) throw error
      return data as unknown as ListRow[]
    },
    setListActive: (id, active) =>
      changed(db.from("customer_lists").update({ is_active: active }).eq("id", id).select("id")),
    async importRows(list, rows, dryRun) {
      const { data, error } = await db.rpc("customer_rows_import", {
        p_list: typeof list === "string" ? list : null,
        p_new: typeof list === "string" ? null : list,
        p_rows: rows,
        p_dry_run: dryRun,
      })
      if (error) refusal(error)
      return data as ImportCounts
    },
    async listFailed(id, message) {
      const { error } = await db
        .from("customer_lists")
        .update({
          last_read_at: new Date().toISOString(),
          last_status: "failed",
          last_error: message,
        })
        .eq("id", id)
      if (error) throw error
    },
    async attention(limit) {
      const { data, error, count } = await db
        .from("customer_list_rows")
        .select(
          "list_id, row_key, line, status, problems, details, missing_since," +
            " customer:enrolments (name, email)",
          { count: "exact" }
        )
        .is("dismissed_at", null)
        .or(
          "status.in.(problem,duplicate),missing_since.not.is.null,and(status.eq.added,problems.neq.{})"
        )
        .order("first_seen_at", { ascending: false })
        .order("line")
        .limit(limit)
      if (error) throw error
      return { rows: data as unknown as AttentionRow[], total: count ?? 0 }
    },
    dismiss: (listId, key) =>
      changed(
        db
          .from("customer_list_rows")
          .update({ dismissed_at: new Date().toISOString() })
          .eq("list_id", listId)
          .eq("row_key", key)
          .select("line")
      ),
    async customers({ status, sourceId, search }, from, size) {
      let query = places().select(CUSTOMER_COLUMNS, { count: "exact" })
      if (status) query = query.eq("status", status)
      if (sourceId) query = query.eq("source_id", sourceId)
      // Only signs that mean nothing in a PostgREST filter.
      const words = (search ?? "").replace(/[^\p{L}\p{M}\p{N}@+\- ]/gu, "_").trim()
      if (words) {
        const like = `"%${words}%"`
        query = query.or(
          ["name", "email", "phone", "payment_ref"].map((c) => `${c}.ilike.${like}`).join(",")
        )
      }
      const { data, error, count } = await query
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, from + size - 1)
      // A page after the last one isn't an error.
      if (error && error.code !== "PGRST103") throw error
      return { rows: (data ?? []) as unknown as CustomerRow[], total: count ?? 0 }
    },
    async statusCounts() {
      const count = async (status: CustomerStatus) => {
        const { count: n, error } = await places()
          .select("id", { count: "exact", head: true })
          .eq("status", status)
        if (error) throw error
        return n ?? 0
      }
      const [open, joined, cancelled] = await Promise.all([
        count("open"),
        count("joined"),
        count("cancelled"),
      ])
      return { open, joined, cancelled }
    },
    async waiting(onlyNotSent) {
      const all: CustomerRow[] = []
      for (;;) {
        let query = places().select(CUSTOMER_COLUMNS).eq("status", "open")
        if (onlyNotSent) query = query.is("link_shared_at", null)
        const { data, error } = await query
          .order("created_at")
          .order("id")
          .range(all.length, all.length + PAGE - 1)
        if (error) throw error
        all.push(...(data as unknown as CustomerRow[]))
        if (data.length < PAGE) return all
      }
    },
    async createCustomer(customer) {
      const { data, error } = await places().insert(customer).select(CUSTOMER_COLUMNS).single()
      if (error) refusal(error)
      return data as unknown as CustomerRow
    },
    async customer(id) {
      const { data, error } = await places().select(CUSTOMER_COLUMNS).eq("id", id).maybeSingle()
      if (error) throw error
      return data as unknown as CustomerRow | null
    },
    cancel: (id) =>
      changed(
        places()
          .update({ status: "cancelled", cancelled_at: new Date().toISOString() })
          .eq("id", id)
          .neq("status", "cancelled")
          .select("id")
      ),
    async restore(id) {
      const { data, error } = await places().select("user_id").eq("id", id).maybeSingle()
      if (error) throw error
      if (!data) return false
      return changed(
        places()
          .update({ status: data.user_id ? "joined" : "open", cancelled_at: null })
          .eq("id", id)
          .eq("status", "cancelled")
          .not("email", "is", null)
          .select("id")
      )
    },
    renewLink: (row) =>
      changed(
        places()
          .update({ link_version: row.link_version + 1, link_shared_at: null })
          .eq("id", row.id)
          .eq("status", "open")
          .eq("link_version", row.link_version)
          .select("id")
      ),
    async markShared(ids) {
      const link_shared_at = new Date().toISOString()
      // The ids travel in the address, which has a limit.
      for (let i = 0; i < ids.length; i += 100) {
        const { error } = await places()
          .update({ link_shared_at })
          .in("id", ids.slice(i, i + 100))
        if (error) throw error
      }
    },
    erase: (id) =>
      changed(places().update({ email: null }).eq("id", id).not("email", "is", null).select("id")),
    async join(id, version, userId) {
      const { data, error } = await db.rpc("enrolment_join", {
        p_enrolment: id,
        p_version: version,
        p_user: userId,
      })
      if (error) throw error
      return data as JoinResult
    },
    async memberships(userId) {
      const { data, error } = await places()
        .select("programme_id, joined_at, programme:programmes (name, country)")
        .eq("user_id", userId)
        .eq("status", "joined")
        .order("joined_at")
      if (error) throw error
      return (
        data as unknown as {
          programme_id: string
          joined_at: string
          programme: { name: string; country: string }
        }[]
      ).map(({ programme, ...row }) => ({ ...row, ...programme }))
    },
    async exportFor(userId) {
      const [mine, came] = await Promise.all([
        places().select(CUSTOMER_COLUMNS).eq("user_id", userId),
        db
          .from("account_sources")
          .select("source:customer_sources (name)")
          .eq("user_id", userId)
          .maybeSingle(),
      ])
      if (mine.error) throw mine.error
      if (came.error) throw came.error
      return {
        places: mine.data as unknown as CustomerRow[],
        cameFrom:
          (came.data as unknown as { source: { name: string } } | null)?.source.name ?? null,
      }
    },
    async visit(slug) {
      const { data, error } = await db.rpc("source_visit", { p_slug: slug })
      if (error) throw error
      return data === true
    },
    async cameFrom(userId, slug) {
      const source = await db.from("customer_sources").select("id").eq("slug", slug).maybeSingle()
      if (source.error) throw source.error
      if (!source.data) return
      const { error } = await db
        .from("account_sources")
        .upsert(
          { user_id: userId, source_id: source.data.id },
          { onConflict: "user_id", ignoreDuplicates: true }
        )
      if (error) throw error
    },
  }
}

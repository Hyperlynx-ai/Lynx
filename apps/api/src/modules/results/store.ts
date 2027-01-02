import type { SupabaseClient } from "@supabase/supabase-js"

import type { ResultCheck, ResultKind, ResultState } from "../../shared/results.js"

/** One of a customer's five results, as public.draft_states() sees it. */
export type StateRow = {
  kind: ResultKind
  /** The posting a CV is for, counted from 1; 0 for the other two. */
  target: number
  state: ResultState
  version_id: string | null
}

/** A row of supabase/migrations/*_deliverables.sql. */
export type VersionRow = {
  id: string
  version: number
  data: unknown
  checks: ResultCheck[]
  open_checks: number
  created_at: string
}
export type VersionSummary = Omit<VersionRow, "data" | "checks">

/**
 * Drafts of what Core customers get (chunk 9.4). The nightly job in services/ai
 * writes them; here they are only read, and asked for again. Uses the service
 * role: routes check for an admin first.
 */
export interface ResultStore {
  /** All five, or none when the customer has no form. */
  states(enrolmentId: string): Promise<StateRow[]>
  summaries(versionIds: string[]): Promise<VersionSummary[]>
  version(id: string): Promise<VersionRow | null>
  /** False when a draft is on its way already, or the customer still owes us something. */
  again(enrolmentId: string, kind: ResultKind, target: number): Promise<boolean>
}

const SUMMARY = "id, version, open_checks, created_at"

export function createSupabaseResultStore(db: SupabaseClient): ResultStore {
  const versions = () => db.from("deliverable_versions")
  return {
    async states(enrolmentId) {
      const { data, error } = await db.rpc("draft_states", { p_enrolment: enrolmentId })
      if (error) throw error
      return data as StateRow[]
    },
    async summaries(versionIds) {
      if (!versionIds.length) return []
      const { data, error } = await versions().select(SUMMARY).in("id", versionIds)
      if (error) throw error
      return data as VersionSummary[]
    },
    async version(id) {
      const { data, error } = await versions()
        .select(`${SUMMARY}, data, checks`)
        .eq("id", id)
        .maybeSingle()
      if (error) throw error
      return data as VersionRow | null
    },
    async again(enrolmentId, kind, target) {
      const { data, error } = await db.rpc("draft_again", {
        p_enrolment: enrolmentId,
        p_kind: kind,
        p_target: target,
      })
      if (error) throw error
      return Boolean(data)
    },
  }
}

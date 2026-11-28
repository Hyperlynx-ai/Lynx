import type { SupabaseClient } from "@supabase/supabase-js"

/** One row of public.opportunity_feed (see the migration). */
export type FeedRow = {
  id: string
  title: string
  company: string | null
  location: string | null
  country: string | null
  city: string | null
  remote: boolean
  employment_type: string | null
  seniority: string | null
  field: string | null
  posted_at: string | null
  deadline: string | null
  url: string
  is_affiliated: boolean
  source_id: string
  source_name: string
  source_kind: string
  match_rank: number | null
  match_score: number | null
  match_label: string | null
  match_reason: string | null
  match_reranked: boolean | null
  saved: boolean
  total: number
}

export type FeedQuery = {
  view: "jobs" | "internships" | "scholarships"
  query?: string | undefined
  country?: string | undefined
  field?: string | undefined
  remote: boolean
  saved: boolean
  /** Affiliated jobs only (posted by approved recruiters). */
  affiliated: boolean
  limit: number
  offset: number
}

export type MatchState = {
  requested_at: string | null
  matched_at: string | null
  matches: number
}

/** One active job with its description, for the job page. */
export type JobRow = Omit<FeedRow, "total"> & {
  description: string | null
  salary_text: string | null
}

/** The candidate's feed, matches and saves, always as the user (RLS applies). */
export interface OpportunityStore {
  feed(query: FeedQuery): Promise<FeedRow[]>
  /** An active job (null if it doesn't exist or is no longer open). */
  job(jobId: string): Promise<JobRow | null>
  matchState(): Promise<MatchState | null>
  /** Returns false if there is no such job. */
  setSaved(jobId: string, state: "saved" | "hidden" | null): Promise<boolean>
}

export function createSupabaseOpportunityStore(
  db: SupabaseClient,
  userId: string
): OpportunityStore {
  return {
    async feed(q) {
      const { data, error } = await db.rpc("opportunity_feed", {
        p_view: q.view,
        p_query: q.query ?? null,
        p_country: q.country ?? null,
        p_field: q.field ?? null,
        p_remote: q.remote,
        p_saved: q.saved,
        p_affiliated: q.affiliated,
        p_limit: q.limit,
        p_offset: q.offset,
      })
      if (error) throw error
      return (data ?? []) as FeedRow[]
    },
    async job(jobId) {
      const [job, match, save] = await Promise.all([
        db
          .from("jobs")
          .select(
            "id, title, company, location, country, city, remote, employment_type, seniority," +
              " field, posted_at, deadline, url, is_affiliated, source_id, description," +
              " salary_text, job_sources(name, kind)"
          )
          .eq("id", jobId)
          .maybeSingle(),
        db
          .from("job_matches")
          .select("rank, score, label, reason, reranked")
          .eq("user_id", userId)
          .eq("job_id", jobId)
          .maybeSingle(),
        db
          .from("job_saves")
          .select("state")
          .eq("user_id", userId)
          .eq("job_id", jobId)
          .maybeSingle(),
      ])
      for (const r of [job, match, save]) if (r.error) throw r.error
      if (!job.data) return null
      const { job_sources: source, ...row } = job.data as unknown as Omit<
        JobRow,
        "source_name" | "source_kind" | `match_${string}` | "saved"
      > & { job_sources: { name: string; kind: string } | null }
      const m = match.data as {
        rank: number
        score: number
        label: string | null
        reason: string | null
        reranked: boolean
      } | null
      return {
        ...row,
        source_name: source?.name ?? row.source_id,
        source_kind: source?.kind ?? "api",
        match_rank: m?.rank ?? null,
        match_score: m?.score ?? null,
        match_label: m?.label ?? null,
        match_reason: m?.reason ?? null,
        match_reranked: m?.reranked ?? null,
        saved: (save.data as { state: string } | null)?.state === "saved",
      }
    },
    async matchState() {
      const { data, error } = await db
        .from("candidate_match_state")
        .select("requested_at, matched_at, matches")
        .eq("user_id", userId)
        .maybeSingle()
      if (error) throw error
      return (data as MatchState | null) ?? null
    },
    async setSaved(jobId, state) {
      if (state === null) {
        const { error } = await db
          .from("job_saves")
          .delete()
          .eq("user_id", userId)
          .eq("job_id", jobId)
        if (error) throw error
        return true
      }
      const { error } = await db
        .from("job_saves")
        .upsert({ user_id: userId, job_id: jobId, state }, { onConflict: "user_id,job_id" })
      if (error?.code === "23503") return false // no such job
      if (error) throw error
      return true
    },
  }
}

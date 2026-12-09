/**
 * In-memory recruiter searches for API tests. The ranking and filtering run
 * in the database (covered by pgTAP); here every search finds the same pool,
 * in its order, and the parameters each run got are kept for assertions.
 * Never imported by app code.
 */
import type { ResultRow, RunParams, SearchRow, SearchStore } from "../modules/search/store.js"

export function poolCandidate(n: number, fields: Partial<ResultRow> = {}): ResultRow {
  return {
    candidate_id: `c0000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    rank: n,
    similarity: 0.9 - n / 100,
    fit: null,
    reason: null,
    short_name: `Person ${n}.`,
    headline: "Frontend Developer",
    target_roles: ["Frontend Developer"],
    experience_level: "mid",
    years_experience: "4.5",
    current_location: "Dubai",
    countries: ["AE"],
    skills: ["react", "typescript", "css", "next.js", "graphql", "jest", "vite", "html", "sass"],
    verified: false,
    score: null,
    ...fields,
  }
}

export function memorySearches(pool: ResultRow[] = []) {
  const rows = new Map<string, SearchRow>()
  const results = new Map<string, ResultRow[]>()
  const runs: RunParams[] = []
  let n = 0
  const store: SearchStore = {
    async recent(recruiterId, fingerprint, since) {
      return (
        [...rows.values()]
          .filter(
            (r) =>
              r.recruiter_id === recruiterId &&
              r.fingerprint === fingerprint &&
              r.created_at >= since
          )
          .at(-1) ?? null
      )
    },
    async run(p) {
      runs.push(p)
      const id = `5ea0c000-0000-4000-8000-${String(++n).padStart(12, "0")}`
      const found = pool.map((r, i) => ({ ...r, rank: i + 1 }))
      rows.set(id, {
        id,
        recruiter_id: p.recruiterId,
        company_id: p.companyId,
        posting_id: p.postingId,
        query: p.query,
        filters: p.filters,
        understood: p.understood,
        fingerprint: p.fingerprint,
        semantic: p.embedding !== null,
        results: found.length,
        rerank_started_at: null,
        reranked_at: null,
        rerank_error: null,
        created_at: new Date().toISOString(),
      })
      results.set(id, found)
      return rows.get(id)!
    },
    async get(id, recruiterId) {
      const row = rows.get(id)
      return row && row.recruiter_id === recruiterId ? { ...row } : null
    },
    async results(id, recruiterId) {
      const row = rows.get(id)
      if (!row || row.recruiter_id !== recruiterId) return []
      return [...(results.get(id) ?? [])].sort((a, b) => a.rank - b.rank)
    },
    async documents(id, recruiterId, limit) {
      return (await store.results(id, recruiterId)).slice(0, limit).map((r) => ({
        candidate_id: r.candidate_id,
        rank: r.rank,
        document: `Target roles: ${r.target_roles?.join(", ")}\nSkills: ${r.skills?.join(", ")}`,
      }))
    },
    async claimRerank(id, recruiterId, staleBefore) {
      const row = rows.get(id)
      if (!row || row.recruiter_id !== recruiterId || row.reranked_at) return false
      if (row.rerank_started_at && row.rerank_started_at >= staleBefore) return false
      row.rerank_started_at = new Date().toISOString()
      row.rerank_error = null
      return true
    },
    async saveRerank(id, items, failure) {
      const row = rows.get(id)!
      row.reranked_at = new Date().toISOString()
      if (failure) {
        row.rerank_error = failure
        return
      }
      for (const item of items ?? []) {
        const result = results.get(id)!.find((r) => r.candidate_id === item.candidate_id)
        if (result) Object.assign(result, { rank: item.rank, fit: item.fit, reason: item.reason })
      }
    },
  }
  return { store, rows, results, runs }
}

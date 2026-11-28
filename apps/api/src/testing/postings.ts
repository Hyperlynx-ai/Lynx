/**
 * In-memory job postings for API tests (the database's status rules are
 * covered by pgTAP). Never imported by app code.
 */
import type { PostingRow, PostingStore } from "../modules/postings/store.js"

export function memoryPostings() {
  const rows = new Map<string, PostingRow>()
  let n = 0
  const uuid = () => `00000000-0000-4000-b000-${String(++n).padStart(12, "0")}`
  const now = () => new Date(Date.UTC(2026, 10, 29, 1, 0, n++)).toISOString()
  const own = (companyId: string, id: string) => {
    const row = rows.get(id)
    return row && row.company_id === companyId ? row : null
  }
  const store: PostingStore = {
    async list(companyId) {
      return [...rows.values()].filter((r) => r.company_id === companyId).reverse()
    },
    async get(companyId, id) {
      return own(companyId, id)
    },
    async create(companyId, _userId, fields) {
      const row: PostingRow = {
        ...fields,
        id: uuid(),
        company_id: companyId,
        status: "draft",
        job_id: null,
        published_at: null,
        closed_at: null,
        created_at: now(),
        updated_at: now(),
      }
      rows.set(row.id, row)
      return row
    },
    async update(companyId, id, fields) {
      const row = own(companyId, id)
      if (!row) return null
      Object.assign(row, fields, { updated_at: now() })
      return row
    },
    async setStatus(companyId, id, status) {
      const row = own(companyId, id)
      if (!row) return null
      row.status = status
      if (status === "published") {
        row.job_id ??= uuid()
        row.published_at ??= now()
        row.closed_at = null
      } else if (status === "closed") row.closed_at = now()
      return row
    },
    async removeDraft(companyId, id) {
      const row = own(companyId, id)
      if (!row || row.status !== "draft" || row.job_id) return false
      rows.delete(id)
      return true
    },
    async publicByJobId() {
      return null
    },
  }
  return { store, rows }
}

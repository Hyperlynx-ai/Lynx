/**
 * Per-user daily limits for each AI task (policy AI-07, SEC-07). Keeps the
 * AI bill predictable and stops one account from draining it. Calls that hit
 * the cap are refused before reaching the AI service.
 */
export const DAILY_CAPS: Record<string, number> = {
  ping: 20,
  cv_parse: 10,
  cv_edit: 60,
  facts_extract: 30,
  job_draft: 30,
  // Once per customer, and again when they change a document (9.3).
  intake_read: 6,
  // One per interview (3 practice a day, verification every 30 days), with
  // room for an agent retry.
  interview_plan: 8,
  // One per interview scored; retries after a failure count too.
  interview_score: 6,
  // Recruiter search (6.2): reading and embedding the words of each new search
  // (the same search within 15 minutes is reused), and Lynx's re-ranking of
  // the top 20.
  candidate_query: 100,
  candidate_rerank: 40,
  // Lynx's chat (7.1, owner 2026-12-11): 20 messages a day per person. Counted
  // here, not from stored messages, so deleting a chat doesn't reset it.
  lynx_chat: 20,
}

/** Tasks not listed get this cap. */
export const DEFAULT_DAILY_CAP = 20

export function dailyCapFor(task: string): number {
  return DAILY_CAPS[task] ?? DEFAULT_DAILY_CAP
}

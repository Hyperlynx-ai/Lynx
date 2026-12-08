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
  // One per interview (3 practice a day, verification every 30 days), with
  // room for an agent retry.
  interview_plan: 8,
  // One per interview scored; retries after a failure count too.
  interview_score: 6,
}

/** Tasks not listed get this cap. */
export const DEFAULT_DAILY_CAP = 20

export function dailyCapFor(task: string): number {
  return DAILY_CAPS[task] ?? DEFAULT_DAILY_CAP
}

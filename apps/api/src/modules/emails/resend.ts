/**
 * Resend's HTTP API (ADR 0016): one endpoint, so no SDK. Never throws: every
 * failure says whether trying again helps.
 */

export type Message = {
  from: string
  to: string
  subject: string
  html: string
  text: string
  headers?: Record<string, string>
  /** Resend sends a message with the same key once within 24 hours. */
  idempotencyKey: string
}

export type SendResult =
  | { ok: true; id: string | null }
  /** `reason` is a short code for the send log, never the address. */
  | { ok: false; retry: "soon" | "tomorrow" | "never"; reason: string }

export type SendEmail = (message: Message) => Promise<SendResult>

const code = (value: unknown, fallback: string) => {
  const text = typeof value === "string" ? value.toLowerCase().replace(/[^a-z0-9]+/g, "_") : ""
  return text.replace(/^_+|_+$/g, "").slice(0, 80) || fallback
}

export function createResendSender(apiKey: string, fetcher: typeof fetch = fetch): SendEmail {
  return async ({ from, to, subject, html, text, headers, idempotencyKey }) => {
    let response: Response
    try {
      response = await fetcher("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({ from, to: [to], subject, html, text, headers }),
        signal: AbortSignal.timeout(15_000),
      })
    } catch {
      return { ok: false, retry: "soon", reason: "no_answer" }
    }
    const body = (await response.json().catch(() => ({}))) as { id?: unknown; name?: unknown }
    if (response.ok) return { ok: true, id: typeof body.id === "string" ? body.id : null }

    const reason = code(body.name, `http_${response.status}`)
    // The key was used with another body: that first email went out, and we
    // stopped before noting it.
    if (reason === "invalid_idempotent_request") return { ok: true, id: null }
    if (reason === "daily_quota_exceeded" || reason === "monthly_quota_exceeded") {
      return { ok: false, retry: "tomorrow", reason }
    }
    // 401 and 403 are our settings (the key, an unverified domain), not this email.
    const later = [401, 403, 408, 409, 429].includes(response.status) || response.status >= 500
    return { ok: false, retry: later ? "soon" : "never", reason }
  }
}

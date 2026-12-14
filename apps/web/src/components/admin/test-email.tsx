"use client"

import { useState } from "react"

import { EMAIL_REASONS, type EmailKind } from "@lynx/shared/emails"
import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"

import { sendTestEmail } from "@/app/admin/emails/actions"

/** Sends the previewed email to the admin themselves. */
export function TestEmail({ kind }: { kind: EmailKind }) {
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<Awaited<ReturnType<typeof sendTestEmail>> | null>(null)

  async function send() {
    setPending(true)
    setResult(null)
    setResult(await sendTestEmail(kind).catch(() => ({ error: "no_answer" })))
    setPending(false)
  }

  return (
    <div className="flex flex-col items-start gap-gap-sm">
      <Button variant="heroSecondary" disabled={pending} onClick={send}>
        {pending ? "Sending…" : "Send it to me"}
      </Button>
      {!result ? null : "to" in result ? (
        <Notice tone="success">Sent to {result.to}.</Notice>
      ) : (
        <Notice tone="error" title="The test wasn't sent">
          {result.error === "daily_limit"
            ? "Today's limit is used up. Try again tomorrow."
            : `${EMAIL_REASONS[result.error] ?? `Resend answered: ${result.error}`}.`}
        </Notice>
      )}
    </div>
  )
}

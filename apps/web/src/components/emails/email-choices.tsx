"use client"

import { useId, useState } from "react"

import { EMAIL_CATEGORIES, type EmailCategory, type EmailChoice } from "@lynx/shared/emails"
import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"

import { Switch } from "@/components/switch"
import { setEmailChoice, setEmailChoiceByLink, type SetEmailChoice } from "@/lib/emails/actions"

/** The person's choices; each change is saved at once and taken back if that fails. */
function useChoices(initial: EmailChoice[], save: SetEmailChoice) {
  const [choices, setChoices] = useState(initial)
  const [pending, setPending] = useState<EmailCategory | null>(null)
  const [status, setStatus] = useState<"saved" | "failed" | null>(null)

  async function set(category: EmailCategory, enabled: boolean) {
    const apply = (on: boolean) =>
      setChoices((all) => all.map((c) => (c.category === category ? { category, enabled: on } : c)))
    apply(enabled)
    setPending(category)
    setStatus(null)
    const { ok } = await save({ category, enabled }).catch(() => ({ ok: false }))
    setPending(null)
    setStatus(ok ? "saved" : "failed")
    if (!ok) apply(!enabled)
  }

  return { choices, pending, status, set }
}

function ChoiceList({ choices, pending, status, set }: ReturnType<typeof useChoices>) {
  const id = useId()
  return (
    <div className="flex flex-col gap-gap-sm">
      <ul className="border-y border-border">
        {choices.map(({ category, enabled }) => {
          const { label, description } = EMAIL_CATEGORIES[category]
          return (
            <li
              key={category}
              className="flex items-start justify-between gap-gap-md border-b border-border-subtle py-4 last:border-b-0"
            >
              <div className="min-w-0">
                <p className="text-label text-text-primary">{label}</p>
                <p id={`${id}-${category}`} className="text-body text-text-secondary">
                  {description}
                </p>
              </div>
              <Switch
                checked={enabled}
                label={label}
                describedBy={`${id}-${category}`}
                disabled={pending !== null}
                onClick={() => set(category, !enabled)}
              />
            </li>
          )
        })}
      </ul>
      <p role="status" className="text-small text-text-secondary">
        {status === "saved" ? "Saved." : ""}
      </p>
      {status === "failed" ? (
        <Notice tone="error">We couldn&apos;t save that. Please try again.</Notice>
      ) : null}
    </div>
  )
}

/** Email switches for the signed-in person (Settings, the admin's email page). */
export function EmailChoices({ choices }: { choices: EmailChoice[] }) {
  return <ChoiceList {...useChoices(choices, setEmailChoice)} />
}

/** The page behind "Turn off these emails": one button for that email, switches for the rest. */
export function EmailLinkChoices({
  token,
  category,
  choices,
}: {
  token: string
  category: EmailCategory
  choices: EmailChoice[]
}) {
  const state = useChoices(choices, (choice) => setEmailChoiceByLink(token, choice))
  // Missing when the account no longer has this choice: then only the switches.
  const choice = state.choices.find((c) => c.category === category)
  const { label } = EMAIL_CATEGORIES[category]
  return (
    <div className="flex flex-col gap-gap-md">
      {!choice ? null : choice.enabled ? (
        <div className="flex flex-col items-start gap-gap-sm">
          <h2 className="text-heading text-text-primary">{label}</h2>
          <Button
            variant="heroPrimary"
            disabled={state.pending !== null}
            onClick={() => state.set(category, false)}
          >
            {state.pending === category ? "Saving…" : "Turn off these emails"}
          </Button>
        </div>
      ) : (
        <Notice tone="success" title={`${label}: off`}>
          You won&apos;t get these emails any more. You can turn them on again below.
        </Notice>
      )}
      <div className="flex flex-col gap-gap-sm">
        <h2 className="text-heading text-text-primary">All your emails</h2>
        <ChoiceList {...state} />
      </div>
    </div>
  )
}

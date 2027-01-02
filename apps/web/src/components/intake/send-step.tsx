"use client"

import { DELIVERY_DAYS, INTAKE_STEPS, type IntakeStep, type Missing } from "@lynx/shared/intake"
import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"

import { intakeError } from "@/lib/intake/errors"

import { LongField } from "./fields"

/** What is missing, by step, or the button that starts the 14 days. */
export function SendStep(props: {
  missing: Missing[]
  notes: string
  onNotes: (notes: string) => void
  /** The form was sent before and given back: the clock only goes on. */
  again: boolean
  sending: boolean
  error: string | null
  onSend: () => void
  onOpen: (step: IntakeStep, field?: string) => void
}) {
  const steps = (Object.keys(INTAKE_STEPS) as IntakeStep[])
    .map((step) => ({ step, items: props.missing.filter((m) => m.step === step) }))
    .filter(({ items }) => items.length)

  return (
    <div className="flex max-w-3xl flex-col gap-gap-md">
      <LongField
        id="notes"
        label="Anything else we should know (optional)"
        hint="For example: a career break, or jobs you don't want."
        value={props.notes}
        onChange={props.onNotes}
        max={3000}
      />
      {steps.length ? (
        <section aria-labelledby="missing" className="flex flex-col gap-gap-sm">
          <h3 id="missing" className="text-heading text-text-primary">
            Still missing
          </h3>
          <ul className="border-t border-border">
            {steps.map(({ step, items }) => (
              <li
                key={step}
                className="grid gap-2 border-b border-border py-4 md:grid-cols-[12rem_minmax(0,1fr)]"
              >
                <span className="text-body text-text-secondary">{INTAKE_STEPS[step]}</span>
                <ul className="flex flex-col items-start gap-2">
                  {items.map((m) => (
                    <li key={m.field}>
                      <button
                        type="button"
                        onClick={() => props.onOpen(m.step, m.field)}
                        className="cursor-pointer text-left text-body [overflow-wrap:anywhere] text-text-primary underline decoration-border-strong underline-offset-4 transition-colors duration-200 ease-standard hover:decoration-accent"
                      >
                        {m.text}
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <Notice tone="success" title="Everything is here">
          {props.again
            ? "Send it again and we go on. Your delivery date moves by the days the form was open."
            : `Your ${DELIVERY_DAYS} days start when you send the form. Until then you can change everything.`}
        </Notice>
      )}
      {props.error ? <Notice tone="error">{intakeError(props.error)}</Notice> : null}
      <Button
        className="self-start"
        disabled={steps.length > 0 || props.sending}
        onClick={props.onSend}
      >
        {props.sending ? "Sending" : "Send the form"}
      </Button>
    </div>
  )
}

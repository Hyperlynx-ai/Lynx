"use client"

import { useState, useTransition, type FormEvent } from "react"

import { Button } from "@lynx/ui/components/button"
import { Field } from "@lynx/ui/components/field"
import { Notice } from "@lynx/ui/components/notice"
import { Textarea } from "@lynx/ui/components/textarea"

import { askCustomer, reopenIntake, takeQuestionBack } from "@/app/admin/customers/actions"
import { customerError } from "@/lib/customers/errors"

/** Asks the customer something. They see it on their page; the clock waits for the answer. */
export function AskCustomer({ customer }: { customer: string }) {
  const [question, setQuestion] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    startTransition(async () => {
      setError(null)
      const result = await askCustomer(customer, question.trim())
      if (!result.ok) return setError(customerError(result.error))
      setQuestion("")
    })
  }
  return (
    <form onSubmit={onSubmit} className="flex max-w-3xl flex-col gap-gap-sm">
      <Field
        htmlFor="question"
        label="New question"
        hint="The 14 days stop until the answer is in. Emails aren't sent yet, so tell them on WhatsApp too."
      >
        <Textarea
          id="question"
          rows={3}
          maxLength={1000}
          value={question}
          aria-describedby="question-hint"
          onChange={(e) => setQuestion(e.target.value)}
        />
      </Field>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button
        type="submit"
        variant="heroSecondary"
        className="self-start"
        disabled={question.trim().length < 3 || pending}
      >
        {pending ? "Asking" : "Ask the customer"}
      </Button>
    </form>
  )
}

/** A step that is said before it is done. */
function Confirmed(props: {
  label: string
  ask: string
  yes: string
  variant?: "link" | "heroSecondary"
  act: () => Promise<{ ok: true } | { ok: false; error: string }>
}) {
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  if (!asking) {
    return (
      <Button
        variant={props.variant ?? "link"}
        className="self-start"
        onClick={() => setAsking(true)}
      >
        {props.label}
      </Button>
    )
  }
  return (
    <div className="flex max-w-[62ch] flex-col items-start gap-2">
      <p className="text-body text-text-secondary">{props.ask}</p>
      <div className="flex gap-4">
        <Button
          variant="link"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await props.act()
              if (result.ok) setAsking(false)
              else setError(customerError(result.error))
            })
          }
        >
          {pending ? "Working" : props.yes}
        </Button>
        <Button variant="link" className="text-text-secondary" onClick={() => setAsking(false)}>
          Keep
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-small text-error">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export const TakeQuestionBack = (props: { customer: string; question: string }) => (
  <Confirmed
    label="Take back"
    ask="The customer no longer sees this question."
    yes="Take it back"
    act={() => takeQuestionBack(props.customer, props.question)}
  />
)

export const ReopenIntake = ({ customer }: { customer: string }) => (
  <Confirmed
    variant="heroSecondary"
    label="Give the form back"
    ask="The customer can change everything and has to send the form again. The 14 days stop until they do."
    yes="Give it back"
    act={() => reopenIntake(customer)}
  />
)

"use client"

import { useState, type FormEvent } from "react"

import { Button } from "@lynx/ui/components/button"
import { Field } from "@lynx/ui/components/field"
import { Notice } from "@lynx/ui/components/notice"
import { Textarea } from "@lynx/ui/components/textarea"

import { answerQuestion } from "@/lib/intake/actions"
import type { TeamQuestion } from "@/lib/intake/api"
import { intakeError } from "@/lib/intake/errors"

/** One open question of the team, and the box for the answer. */
export function AnswerQuestion(props: { programme: string; question: TeamQuestion }) {
  const { id, question } = props.question
  const [answer, setAnswer] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError(null)
    const result = await answerQuestion(props.programme, id, answer.trim())
    setPending(false)
    if (!result.ok) setError(result.error)
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-gap-sm">
      <Field
        htmlFor={id}
        label={<span className="[overflow-wrap:anywhere] whitespace-pre-line">{question}</span>}
      >
        <Textarea
          id={id}
          rows={4}
          maxLength={3000}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
        />
      </Field>
      {error ? <Notice tone="error">{intakeError(error)}</Notice> : null}
      <Button type="submit" className="self-start" disabled={!answer.trim() || pending}>
        {pending ? "Sending" : "Send your answer"}
      </Button>
    </form>
  )
}

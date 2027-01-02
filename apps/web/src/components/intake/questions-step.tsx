"use client"

import type { IntakeQuestion } from "@lynx/shared/intake"
import { Checkbox } from "@lynx/ui/components/checkbox"
import { Field } from "@lynx/ui/components/field"
import { Textarea } from "@lynx/ui/components/textarea"

/** What the documents leave open, asked one thing at a time. */
export function QuestionsStep(props: {
  questions: IntakeQuestion[]
  onChange: (questions: IntakeQuestion[]) => void
}) {
  const set = (id: string, change: Partial<IntakeQuestion>) =>
    props.onChange(props.questions.map((q) => (q.id === id ? { ...q, ...change } : q)))

  return (
    <ol className="flex flex-col gap-gap-lg">
      {props.questions.map((q) => (
        <li key={q.id} className="flex max-w-3xl flex-col gap-gap-sm">
          <Field
            htmlFor={`question-${q.id}`}
            label={<span className="[overflow-wrap:anywhere]">{q.question}</span>}
            hint={q.why || undefined}
          >
            <Textarea
              id={`question-${q.id}`}
              rows={3}
              value={q.answer}
              maxLength={3000}
              disabled={q.skipped}
              aria-describedby={q.why ? `question-${q.id}-hint` : undefined}
              onChange={(e) => set(q.id, { answer: e.target.value })}
            />
          </Field>
          <Checkbox
            label="This doesn't apply to me"
            checked={q.skipped}
            onChange={(e) => set(q.id, { skipped: e.target.checked })}
          />
        </li>
      ))}
    </ol>
  )
}

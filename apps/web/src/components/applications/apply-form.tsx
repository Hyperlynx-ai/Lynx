"use client"

import { useRouter } from "next/navigation"
import { useState, type FormEvent } from "react"

import { ApplyInput, MAX_ANSWER, MAX_NOTE } from "@lynx/shared/applications"
import { Button } from "@lynx/ui/components/button"
import { Field } from "@lynx/ui/components/field"
import { Notice } from "@lynx/ui/components/notice"
import { Select } from "@lynx/ui/components/select"
import { Textarea } from "@lynx/ui/components/textarea"

import { applyToJob } from "@/lib/applications/actions"
import type { ApplyContext } from "@/lib/applications/api"

const ERRORS: Record<string, string> = {
  already_applied: "You've already applied for this job.",
  interview_required: "This job asks for the Lynx interview first. Take it from the job's page.",
  job_not_open: "This job stopped taking applications.",
  cv_not_yours: "Choose one of your CVs.",
  answers_mismatch: "Answer every question.",
}

/**
 * Applying to an affiliated job (roadmap 4.3): which CV version to send, the
 * company's screening questions and an optional note. Says plainly what the
 * company will see before the candidate sends it.
 */
export function ApplyForm({
  jobId,
  company,
  questions,
  cvVersions,
}: {
  jobId: string
  company: string
  questions: string[]
  cvVersions: ApplyContext["cvVersions"]
}) {
  const router = useRouter()
  const defaultCv = cvVersions.find((v) => v.usedForMatching)?.id ?? cvVersions[0]?.id ?? ""
  const [cvVersionId, setCvVersionId] = useState(defaultCv)
  const [answers, setAnswers] = useState<string[]>(questions.map(() => ""))
  const [note, setNote] = useState("")
  const [errors, setErrors] = useState<Record<number, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)
    const missing: Record<number, string> = {}
    answers.forEach((a, i) => {
      if (a.trim().length < 2) missing[i] = "Answer this question in a few words."
    })
    setErrors(missing)
    const parsed = ApplyInput.safeParse({ jobId, cvVersionId, answers, note: note.trim() || null })
    if (Object.keys(missing).length || !parsed.success) {
      setFormError("Check the answers marked below.")
      return
    }
    setPending(true)
    const result = await applyToJob(parsed.data)
    if (!result.ok) {
      setPending(false)
      setFormError(ERRORS[result.error] ?? "Your application wasn't sent. Try again.")
      return
    }
    router.push("/app/applications?applied=1")
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-gap-md">
      <Field
        htmlFor="apply-cv"
        label="CV to send"
        hint="The company sees this version. To change it first, edit or tailor it on your CV page."
      >
        <Select
          id="apply-cv"
          value={cvVersionId}
          onChange={(e) => setCvVersionId(e.target.value)}
          aria-describedby="apply-cv-hint"
        >
          {cvVersions.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
              {v.usedForMatching ? " · used for matching" : ""}
            </option>
          ))}
        </Select>
      </Field>

      {questions.map((question, i) => (
        <Field
          key={question}
          htmlFor={`apply-answer-${i}`}
          label={question}
          error={errors[i]}
          hint={i === 0 ? "A few sentences is enough." : undefined}
        >
          <Textarea
            id={`apply-answer-${i}`}
            value={answers[i]}
            onChange={(e) => setAnswers((a) => a.map((x, j) => (j === i ? e.target.value : x)))}
            aria-invalid={Boolean(errors[i])}
            aria-describedby={
              errors[i] ? `apply-answer-${i}-error` : i === 0 ? `apply-answer-${i}-hint` : undefined
            }
            maxLength={MAX_ANSWER}
            rows={3}
            required
          />
        </Field>
      ))}

      <Field
        htmlFor="apply-note"
        label={`Note to ${company}`}
        hint={`Optional. Why this role, or anything the CV doesn't say. ${MAX_NOTE.toLocaleString("en-GB")} characters at most.`}
      >
        <Textarea
          id="apply-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          aria-describedby="apply-note-hint"
          maxLength={MAX_NOTE}
          rows={4}
        />
      </Field>

      <Notice title={`What ${company} will see`}>
        Your profile, your email and phone number, your answers and the CV you chose, even if you
        hid your profile from recruiter search. Only {company} sees them, and you can withdraw while
        they review it.
      </Notice>

      {formError ? (
        <Notice tone="error" title="Not sent">
          {formError}
        </Notice>
      ) : null}

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending" : "Send application"}
        </Button>
      </div>
    </form>
  )
}

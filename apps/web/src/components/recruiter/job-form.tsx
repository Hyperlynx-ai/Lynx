"use client"

import { Sparkles } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, type FormEvent } from "react"

import { COUNTRIES } from "@lynx/shared/candidate"
import { INTERVIEW_MINUTES } from "@lynx/shared/interviews"
import { FIELDS_OF_WORK } from "@lynx/shared/jobs"
import {
  CURRENCIES,
  MAX_SCREENING_QUESTIONS,
  MIN_PUBLISHED_DESCRIPTION,
  POSTING_TYPES,
  PostingInput,
  publishProblems,
  SALARY_PERIODS,
  salaryText,
  SENIORITIES,
} from "@lynx/shared/postings"
import { Button } from "@lynx/ui/components/button"
import { Checkbox } from "@lynx/ui/components/checkbox"
import { Field } from "@lynx/ui/components/field"
import { Input } from "@lynx/ui/components/input"
import { Notice } from "@lynx/ui/components/notice"
import { Panel } from "@lynx/ui/components/panel"
import { Select } from "@lynx/ui/components/select"
import { LoadingState } from "@lynx/ui/components/states"
import { Textarea } from "@lynx/ui/components/textarea"

import {
  createJob,
  deleteJob,
  draftDescription,
  setJobStatus,
  updateJob,
} from "@/lib/recruiter/job-actions"
import type { Posting } from "@/lib/recruiter/jobs"
import { shortLabel } from "@/lib/text"

import type { JobFormValues } from "./job-form-values"

type FieldName = keyof JobFormValues

const MESSAGES: Partial<Record<FieldName, string>> = {
  title: "Enter the job title.",
  field: "Choose a field of work.",
  country: "Choose a country, or mark the job remote.",
  salaryMin: "Use a whole number.",
  salaryMax: "Use a number at least as high as the minimum.",
  salaryCurrency: "Choose the currency and period.",
  screeningQuestions: "Each question needs 5 to 200 characters.",
  deadline: "Use a date like 31/01/2027.",
}

const PROBLEMS: Record<string, string> = {
  description_too_short: `Write a description of at least ${MIN_PUBLISHED_DESCRIPTION} characters before publishing.`,
  deadline_passed: "The apply-by date has passed. Choose a later date or clear it.",
}

const SORTED_COUNTRIES = Object.entries(COUNTRIES).sort((a, b) => a[1].localeCompare(b[1]))
const today = () => new Date().toISOString().slice(0, 10)

/** Form values -> the API's job input (numbers, nulls). */
function toInput(v: JobFormValues) {
  const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(/[,\s]/g, "")))
  const salaryMin = num(v.salaryMin)
  const salaryMax = num(v.salaryMax)
  const hasSalary = salaryMin !== null || salaryMax !== null
  return {
    title: v.title,
    employmentType: v.employmentType,
    field: v.field,
    seniority: v.seniority,
    country: v.country || null,
    city: v.city.trim() || null,
    remote: v.remote,
    salaryMin,
    salaryMax,
    salaryCurrency: hasSalary ? v.salaryCurrency : null,
    salaryPeriod: hasSalary ? v.salaryPeriod : null,
    description: v.description,
    deadline: v.deadline || null,
    screeningQuestions: v.screeningQuestions.map((q) => q.trim()).filter(Boolean),
    requireInterview: v.requireInterview,
  }
}

/**
 * The job form (roadmap 4.2): the role, where, pay, the description with
 * "Draft with Lynx", and how candidates apply. Saves drafts, publishes
 * (approved companies only), closes and reopens.
 */
export function JobForm({
  job,
  initial,
  canPublish,
  companyName,
}: {
  /** The saved job, or null for a new one. */
  job: Posting | null
  initial: JobFormValues
  canPublish: boolean
  companyName: string
}) {
  const router = useRouter()
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [pending, setPending] = useState<null | "save" | "publish" | "close" | "delete">(null)
  const [confirm, setConfirm] = useState<null | "close" | "delete">(null)
  const [notes, setNotes] = useState("")
  const [drafting, setDrafting] = useState(false)
  const [draftNote, setDraftNote] = useState<{ tone: "info" | "error"; text: string } | null>(null)
  /** The description before Lynx's draft replaced it (for Undo). */
  const [previous, setPrevious] = useState<string | null>(null)

  /** The description as last saved, here or elsewhere (Apply in Lynx's panel, a colleague). */
  const [known, setKnown] = useState(job?.description ?? "")
  if (job && job.description !== known) {
    setKnown(job.description)
    if (values.description === known) {
      setValues((v) => ({ ...v, description: job.description }))
    } else if (values.description.trim() !== job.description) {
      setPrevious(null)
      setDraftNote({
        tone: "info",
        text: "The saved description changed while you were editing. Saving replaces it with the text below.",
      })
    }
  }

  const status = job?.status ?? "draft"
  const set = <K extends FieldName>(key: K, value: JobFormValues[K]) => {
    setSaved(null)
    setValues((v) => ({ ...v, [key]: value }))
  }

  /** Checks the form; returns the API input or null (and shows field errors). */
  function validate(forPublish: boolean) {
    const input = toInput(values)
    const parsed = PostingInput.safeParse(input)
    const next: Partial<Record<FieldName, string>> = {}
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as FieldName
        next[key] ??= MESSAGES[key] ?? issue.message
      }
    }
    if (forPublish) {
      for (const problem of publishProblems(input, today())) {
        if (problem === "description_too_short") next.description = PROBLEMS[problem]
        if (problem === "deadline_passed") next.deadline = PROBLEMS[problem]
      }
    }
    setErrors(next)
    if (Object.keys(next).length || !parsed.success) {
      setFormError("Check the fields marked below.")
      return null
    }
    setFormError(null)
    return parsed.data
  }

  async function save(publish: boolean) {
    setSaved(null)
    const input = validate(publish || status === "published")
    if (!input) return
    setPending(publish ? "publish" : "save")
    const result = job ? await updateJob(job.id, input) : await createJob(input)
    if (!result.ok) {
      setPending(null)
      setFormError(
        result.problems?.map((p) => PROBLEMS[p] ?? p).join(" ") ??
          "The job wasn't saved. Try again."
      )
      return
    }
    const id = result.data.job.id
    if (publish) {
      const published = await setJobStatus(id, "published")
      setPending(null)
      if (!published.ok) {
        setFormError(
          published.error === "company_not_approved"
            ? `Saved as a draft. You can publish once Hyperlynx approves ${companyName}.`
            : (published.problems?.map((p) => PROBLEMS[p] ?? p).join(" ") ??
                "Saved, but not published. Try again.")
        )
        if (!job) router.replace(`/recruiter/jobs/${id}?saved=draft`)
        return
      }
      setSaved("Published. Candidates see it in their opportunities now.")
    } else {
      setPending(null)
      setSaved(status === "published" ? "Changes saved and live." : "Draft saved.")
    }
    if (!job) router.replace(`/recruiter/jobs/${id}?saved=${publish ? "published" : "draft"}`)
    else router.refresh()
  }

  async function changeStatus(next: "published" | "closed") {
    if (!job) return
    setPending(next === "closed" ? "close" : "publish")
    const result = await setJobStatus(job.id, next)
    setPending(null)
    setConfirm(null)
    if (!result.ok) {
      setFormError(
        result.problems?.map((p) => PROBLEMS[p] ?? p).join(" ") ?? "That didn't work. Try again."
      )
      return
    }
    setSaved(next === "closed" ? "Closed. It left the candidate feed." : "Reopened and live.")
    router.refresh()
  }

  async function remove() {
    if (!job) return
    setPending("delete")
    const result = await deleteJob(job.id)
    if (!result.ok) {
      setPending(null)
      setFormError("The draft wasn't deleted. Try again.")
      return
    }
    router.replace("/recruiter/jobs")
  }

  async function draft() {
    setDraftNote(null)
    if (!values.title.trim() || !values.field) {
      setDraftNote({ tone: "error", text: "Add the job title and field of work first." })
      return
    }
    const input = toInput(values)
    setDrafting(true)
    const result = await draftDescription({
      title: input.title,
      employmentType: input.employmentType as "full_time",
      field: input.field as "other",
      seniority: input.seniority as "entry",
      country: input.country as "AE" | null,
      city: input.city,
      remote: input.remote,
      salary: salaryText(
        input.salaryMin,
        input.salaryMax,
        input.salaryCurrency,
        input.salaryPeriod
      ),
      notes,
    })
    setDrafting(false)
    if (!result.ok) {
      setDraftNote({
        tone: "error",
        text:
          result.error === "daily_limit"
            ? "You've used today's Lynx drafts. Write it yourself, or try again tomorrow."
            : "Lynx couldn't write a draft just now. Try again in a minute.",
      })
      return
    }
    setPrevious(values.description.trim() ? values.description : null)
    set("description", result.data.description)
    setDraftNote({
      tone: "info",
      text: result.data.leftOut.length
        ? `Lynx left out ${result.data.leftOut.join(", ")}: Hyperlynx doesn't allow requirements about age, gender, nationality, religion or similar. Read the draft and edit it before publishing.`
        : "Read the draft and edit it before publishing: you know the role best.",
    })
  }

  const describedBy = (name: FieldName, hint = false) =>
    errors[name] ? `job-${name}-error` : hint ? `job-${name}-hint` : undefined
  const questions = values.screeningQuestions

  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        void save(false)
      }}
      noValidate
      className="flex flex-col gap-gap-md"
    >
      <Panel className="flex flex-col gap-gap-md">
        <h2 className="text-heading text-text-primary">The role</h2>
        <Field htmlFor="job-title" label="Job title" error={errors.title}>
          <Input
            id="job-title"
            value={values.title}
            onChange={(e) => set("title", e.target.value)}
            aria-invalid={Boolean(errors.title)}
            aria-describedby={describedBy("title")}
            maxLength={200}
            placeholder="Junior Data Analyst"
            required
          />
        </Field>
        <div className="grid gap-gap-md md:grid-cols-3">
          <Field htmlFor="job-employmentType" label="Type">
            <Select
              id="job-employmentType"
              value={values.employmentType}
              onChange={(e) => set("employmentType", e.target.value)}
            >
              {Object.entries(POSTING_TYPES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field htmlFor="job-field" label="Field of work" error={errors.field}>
            <Select
              id="job-field"
              value={values.field}
              onChange={(e) => set("field", e.target.value)}
              aria-invalid={Boolean(errors.field)}
              aria-describedby={describedBy("field")}
            >
              <option value="">Choose a field</option>
              {Object.entries(FIELDS_OF_WORK).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field htmlFor="job-seniority" label="Level">
            <Select
              id="job-seniority"
              value={values.seniority}
              onChange={(e) => set("seniority", e.target.value)}
            >
              {Object.entries(SENIORITIES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Panel>

      <Panel className="flex flex-col gap-gap-md">
        <h2 className="text-heading text-text-primary">Where</h2>
        <div className="grid gap-gap-md md:grid-cols-2">
          <Field htmlFor="job-country" label="Country" error={errors.country}>
            <Select
              id="job-country"
              value={values.country}
              onChange={(e) => set("country", e.target.value)}
              aria-invalid={Boolean(errors.country)}
              aria-describedby={describedBy("country")}
            >
              <option value="">{values.remote ? "Anywhere" : "Choose a country"}</option>
              {SORTED_COUNTRIES.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>
          <Field htmlFor="job-city" label="City">
            <Input
              id="job-city"
              value={values.city}
              onChange={(e) => set("city", e.target.value)}
              maxLength={120}
              placeholder="Dubai"
            />
          </Field>
        </div>
        <Checkbox
          checked={values.remote}
          onChange={(e) => set("remote", e.target.checked)}
          label="Remote"
          description="Candidates can work from elsewhere. Leave the country empty if it's open to anywhere."
        />
      </Panel>

      <Panel className="flex flex-col gap-gap-md">
        <div className="flex flex-col gap-1">
          <h2 className="text-heading text-text-primary">Pay</h2>
          <p className="text-body text-text-secondary">
            Optional. Shown on the job when you add it.
          </p>
        </div>
        <div className="grid gap-gap-md sm:grid-cols-2 lg:grid-cols-4">
          <Field htmlFor="job-salaryMin" label="From" error={errors.salaryMin}>
            <Input
              id="job-salaryMin"
              inputMode="numeric"
              value={values.salaryMin}
              onChange={(e) => set("salaryMin", e.target.value)}
              aria-invalid={Boolean(errors.salaryMin)}
              aria-describedby={describedBy("salaryMin")}
              placeholder="8,000"
              className="font-mono tabular"
            />
          </Field>
          <Field htmlFor="job-salaryMax" label="To" error={errors.salaryMax}>
            <Input
              id="job-salaryMax"
              inputMode="numeric"
              value={values.salaryMax}
              onChange={(e) => set("salaryMax", e.target.value)}
              aria-invalid={Boolean(errors.salaryMax)}
              aria-describedby={describedBy("salaryMax")}
              placeholder="12,000"
              className="font-mono tabular"
            />
          </Field>
          <Field htmlFor="job-salaryCurrency" label="Currency" error={errors.salaryCurrency}>
            <Select
              id="job-salaryCurrency"
              value={values.salaryCurrency}
              onChange={(e) => set("salaryCurrency", e.target.value)}
              aria-describedby={describedBy("salaryCurrency")}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
          <Field htmlFor="job-salaryPeriod" label="Period">
            <Select
              id="job-salaryPeriod"
              value={values.salaryPeriod}
              onChange={(e) => set("salaryPeriod", e.target.value)}
            >
              {Object.entries(SALARY_PERIODS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Panel>

      <Panel className="flex flex-col gap-gap-md">
        <h2 className="text-heading text-text-primary">Description</h2>
        <div className="flex flex-col gap-gap-sm bg-neutral-tint p-4">
          <Field
            htmlFor="job-notes"
            label="Notes for Lynx"
            hint="Skills, duties, who they work with, what you offer. Lynx writes a first draft from these and the details above."
          >
            <Textarea
              id="job-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={3000}
              rows={3}
              aria-describedby="job-notes-hint"
            />
          </Field>
          <div className="flex flex-wrap items-center gap-gap-sm">
            <Button type="button" variant="heroSecondary" disabled={drafting} onClick={draft}>
              <Sparkles aria-hidden="true" className="size-4" />
              {drafting ? "Drafting" : "Draft with Lynx"}
            </Button>
            {drafting ? <LoadingState label="Lynx is writing, about 20 seconds" /> : null}
          </div>
          {draftNote ? (
            <Notice tone={draftNote.tone === "error" ? "error" : "info"}>
              {draftNote.text}
              {previous !== null && draftNote.tone === "info" ? (
                <>
                  {" "}
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto"
                    onClick={() => {
                      set("description", previous)
                      setPrevious(null)
                      setDraftNote(null)
                    }}
                  >
                    Undo: bring back your text
                  </Button>
                </>
              ) : null}
            </Notice>
          ) : null}
        </div>
        <Field
          htmlFor="job-description"
          label="Job description"
          hint={`Plain text. Start a line with "- " for a bullet point; a short line ending in ":" becomes a heading. At least ${MIN_PUBLISHED_DESCRIPTION} characters to publish.`}
          error={errors.description}
        >
          <Textarea
            id="job-description"
            value={values.description}
            onChange={(e) => set("description", e.target.value)}
            aria-invalid={Boolean(errors.description)}
            aria-describedby={describedBy("description", true)}
            maxLength={20000}
            rows={16}
          />
        </Field>
      </Panel>

      <Panel className="flex flex-col gap-gap-md">
        <h2 className="text-heading text-text-primary">Applying</h2>
        <Field
          htmlFor="job-deadline"
          label="Apply by"
          hint="Optional. The job leaves the feed after this date."
          error={errors.deadline}
          className="max-w-xs"
        >
          <Input
            id="job-deadline"
            type="date"
            value={values.deadline}
            min={today()}
            onChange={(e) => set("deadline", e.target.value)}
            aria-invalid={Boolean(errors.deadline)}
            aria-describedby={describedBy("deadline", true)}
            className="font-mono tabular"
          />
        </Field>
        <fieldset className="flex flex-col gap-gap-sm">
          <legend className="mb-1 text-label text-text-primary">Screening questions</legend>
          <p id="job-screeningQuestions-hint" className="text-body text-text-secondary">
            Optional, up to {MAX_SCREENING_QUESTIONS}. Candidates answer them in a few sentences
            when they apply.
          </p>
          {questions.map((q, i) => (
            <div key={i} className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <label htmlFor={`job-question-${i}`} className="sr-only">
                Question {i + 1}
              </label>
              <Input
                id={`job-question-${i}`}
                value={q}
                onChange={(e) =>
                  set(
                    "screeningQuestions",
                    questions.map((x, j) => (j === i ? e.target.value : x))
                  )
                }
                maxLength={200}
                placeholder="Do you hold a valid UAE work permit?"
                aria-invalid={Boolean(errors.screeningQuestions) && q.trim().length < 5}
              />
              <Button
                type="button"
                variant="link"
                className="self-start sm:self-auto"
                onClick={() =>
                  set(
                    "screeningQuestions",
                    questions.filter((_, j) => j !== i)
                  )
                }
              >
                Remove
              </Button>
            </div>
          ))}
          {errors.screeningQuestions ? (
            <p className="text-small text-error">
              <span aria-hidden="true" className="font-mono">
                !{" "}
              </span>
              {errors.screeningQuestions}
            </p>
          ) : null}
          {questions.length < MAX_SCREENING_QUESTIONS ? (
            <Button
              type="button"
              variant="link"
              className="self-start"
              onClick={() => set("screeningQuestions", [...questions, ""])}
            >
              Add a question
            </Button>
          ) : null}
        </fieldset>
        <Checkbox
          checked={values.requireInterview}
          onChange={(e) => set("requireInterview", e.target.checked)}
          label="Require a Lynx interview"
          description={`Candidates take a ${INTERVIEW_MINUTES}-minute Lynx interview built from this job's description before they apply: recorded, proctored and one try each. You see their scores and integrity summary with the application.`}
        />
      </Panel>

      {formError ? (
        <Notice tone="error" title="Not saved">
          {formError}
        </Notice>
      ) : null}
      {saved ? <Notice tone="success">{saved}</Notice> : null}
      {!canPublish && status !== "published" ? (
        <Notice title="Publishing opens after approval">
          You can save drafts now. Once Hyperlynx approves {companyName}, publish them from here.
        </Notice>
      ) : null}

      <div className="flex flex-wrap items-center gap-gap-sm">
        {status === "draft" ? (
          <>
            {canPublish ? (
              <Button type="button" disabled={pending !== null} onClick={() => save(true)}>
                {pending === "publish" ? "Publishing" : "Publish job"}
              </Button>
            ) : null}
            <Button
              type="submit"
              variant={canPublish ? "heroSecondary" : "heroPrimary"}
              disabled={pending !== null}
            >
              {pending === "save" ? "Saving" : "Save draft"}
            </Button>
          </>
        ) : (
          <Button type="submit" disabled={pending !== null}>
            {pending === "save" ? "Saving" : "Save changes"}
          </Button>
        )}
        {job && status === "closed" && canPublish ? (
          <Button
            type="button"
            variant="heroSecondary"
            disabled={pending !== null}
            onClick={() => changeStatus("published")}
          >
            {pending === "publish" ? "Reopening" : "Reopen job"}
          </Button>
        ) : null}
        {job && status === "published" ? (
          confirm === "close" ? (
            <>
              <Button
                type="button"
                variant="link"
                disabled={pending !== null}
                onClick={() => changeStatus("closed")}
              >
                {`Close ${shortLabel(job.title)}`}
              </Button>
              <Button type="button" variant="link" onClick={() => setConfirm(null)}>
                Keep open
              </Button>
            </>
          ) : (
            <Button type="button" variant="link" onClick={() => setConfirm("close")}>
              Close job
            </Button>
          )
        ) : null}
        {job && status === "draft" ? (
          confirm === "delete" ? (
            <>
              <Button type="button" variant="link" disabled={pending !== null} onClick={remove}>
                Delete this draft
              </Button>
              <Button type="button" variant="link" onClick={() => setConfirm(null)}>
                Keep
              </Button>
            </>
          ) : (
            <Button type="button" variant="link" onClick={() => setConfirm("delete")}>
              Delete draft
            </Button>
          )
        ) : null}
      </div>
      {confirm === "close" ? (
        <p className="text-small text-text-secondary">
          Closing takes the job out of the candidate feed. Applications you received stay here, and
          you can reopen it later.
        </p>
      ) : null}
    </form>
  )
}

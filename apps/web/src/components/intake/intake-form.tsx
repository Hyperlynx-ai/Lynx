"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useRef, useState } from "react"

import { INTAKE_STEPS, missingIn, type IntakeChanges, type IntakeStep } from "@lynx/shared/intake"
import { Button } from "@lynx/ui/components/button"
import { cn } from "@lynx/ui/lib/utils"

import { sendIntake } from "@/lib/intake/actions"
import type { Intake } from "@/lib/intake/api"
import { Autosave, type SaveState } from "@/lib/intake/autosave"
import { combine } from "@/lib/intake/combine"
import { readDocuments, saveIntake, type IntakeResult } from "@/lib/intake/requests"

import { AboutStep } from "./about-step"
import { DocumentsStep } from "./documents-step"
import { MissingContext } from "./fields"
import { JobsStep } from "./jobs-step"
import { QuestionsStep } from "./questions-step"
import { ReadingNotice, type Reading } from "./reading-notice"
import { SendStep } from "./send-step"
import { StepRail } from "./step-rail"
import { TargetsStep } from "./targets-step"
import { useUpload } from "./use-upload"

const STEPS = Object.keys(INTAKE_STEPS) as IntakeStep[]

function stepIn(query: { get: (key: string) => string | null }): IntakeStep {
  const step = query.get("step") as IntakeStep | null
  return step && STEPS.includes(step) ? step : "documents"
}

const LEDES: Record<IntakeStep, string> = {
  documents: "Lynx reads both, so that you check most of the form instead of typing it.",
  about:
    "We need this for your applications in Dubai. Your passport name, nationality and phone number are only for our team.",
  targets:
    "Choose three jobs in Dubai that you'd like to have. Each of your CVs is written for one of them. They may be the same kind of job.",
  jobs: "Lynx filled in what your documents say. Correct it, and add what is missing: these answers become the strongest lines of your CVs.",
  questions:
    "These are about what the job postings ask for and your documents don't show. Short answers are fine.",
  send: "We check your answers and come back to you if something is unclear.",
}

const SAVE_TEXT: Record<SaveState, string> = {
  saved: "Saved",
  saving: "Saving",
  failed: "Not saved, trying again",
}

/**
 * The newest state of the form in this browser. "Back" can show an older copy
 * of the page, and typing into that would bring old answers back.
 */
let newest: Intake | null = null

/**
 * The intake form (chunk 9.3): six steps in any order, saved while people
 * type. Lynx reads the documents when somebody first opens "Your experience".
 */
export function IntakeForm(props: {
  programme: string
  userId: string
  initial: Intake
  cvTrouble: boolean
}) {
  const { programme } = props
  const router = useRouter()
  const [step, setStep] = useState(stepIn(useSearchParams()))
  useEffect(() => {
    const back = () => setStep(stepIn(new URLSearchParams(window.location.search)))
    window.addEventListener("popstate", back)
    return () => window.removeEventListener("popstate", back)
  }, [])

  const [intake, setIntake] = useState(() =>
    newest ? combine(newest, props.initial) : props.initial
  )
  const update = (next: Intake) => {
    newest = newest ? combine(newest, next) : next
    setIntake((now) => combine(now, next))
  }
  const [answers, setAnswers] = useState(intake.answers)
  const [saving, setSaving] = useState<SaveState>("saved")
  const [reading, setReading] = useState<Reading>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [saver] = useState(
    () =>
      new Autosave<IntakeChanges>(async (changes) => {
        const result = await saveIntake(programme, changes)
        if (result.ok) update(result.intake)
        // Sent in another window: the page knows where to go.
        else if (result.error === "already_sent") router.refresh()
        return result.ok
      }, setSaving)
  )
  useEffect(() => {
    const hidden = () => document.visibilityState === "hidden" && void saver.flush()
    const leaving = (event: BeforeUnloadEvent) => {
      if (saver.unsaved) event.preventDefault()
    }
    document.addEventListener("visibilitychange", hidden)
    window.addEventListener("beforeunload", leaving)
    return () => {
      document.removeEventListener("visibilitychange", hidden)
      window.removeEventListener("beforeunload", leaving)
      void saver.flush().then(() => saver.stop())
    }
  }, [saver])

  const change = (changes: IntakeChanges) => {
    setAnswers((before) => ({
      ...before,
      ...changes,
      questions: changes.questions
        ? before.questions.map((q) => ({
            ...q,
            ...changes.questions!.find((given) => given.id === q.id),
          }))
        : before.questions,
    }))
    saver.add(changes)
  }

  // What is typed while the file is read counts, so this looks at the answers of then.
  const typed = useRef(answers)
  useEffect(() => {
    typed.current = answers
  })
  const upload = { programme, userId: props.userId }
  const cv = useUpload({ ...upload, document: "cv", onRead: update })
  const linkedin = useUpload({
    ...upload,
    document: "linkedin",
    onRead: (read) => {
      update(read)
      // The PDF has the profile's address, unless they typed it already.
      const { linkedinUrl } = read.answers.about
      const { about } = typed.current
      if (linkedinUrl && !about.linkedinUrl.trim()) change({ about: { ...about, linkedinUrl } })
    },
  })

  // Opening a step: its heading gets the focus, or the field somebody came for.
  const focus = useRef<string | null>(null)
  const open = (next: IntakeStep, field?: string) => {
    focus.current = field ?? "step-heading"
    window.history.pushState(null, "", `?step=${next}`)
    setStep(next)
    // Coming back to the same step changes nothing that would run the effect.
    if (next === step) show()
  }
  const show = () => {
    const element = focus.current ? document.getElementById(focus.current) : null
    focus.current = null
    if (!element) return
    element.focus({ preventScroll: true })
    element.scrollIntoView({ block: element.id === "step-heading" ? "start" : "center" })
  }
  useEffect(show, [step])

  const hasTarget = answers.targets.some((t) => t.title.trim() && t.posting.trim())
  const before =
    !intake.cv || !intake.linkedin
      ? {
          text: "Add your CV and your LinkedIn profile first.",
          open: () => open("documents", intake.cv ? "linkedin" : "cv"),
        }
      : !hasTarget
        ? {
            text: "Add the title and the text of at least one job you want first.",
            open: () => open("targets", "title-0"),
          }
        : null

  async function read(withoutLynx: boolean) {
    setReading("busy")
    // Lynx reads what is saved.
    if (!(await saver.flush())) return setReading({ error: "not_saved" })
    const result = await readDocuments(programme, withoutLynx)
    if (!result.ok) return setReading({ error: result.error })
    update(result.intake)
    const { jobs, questions } = result.intake.answers
    setAnswers((now) => ({ ...now, jobs, questions }))
    setReading(null)
  }
  const needsReading = intake.toRead && (step === "jobs" || step === "questions")
  const canRead = needsReading && !before && reading === null
  const readOnce = useRef(read)
  useEffect(() => {
    readOnce.current = read
  })
  useEffect(() => {
    // Not in the same tick, so that React's second test run in development reads once.
    if (!canRead) return
    const timer = setTimeout(() => void readOnce.current(false), 0)
    return () => clearTimeout(timer)
  }, [canRead])

  async function send() {
    setSending(true)
    setError(null)
    const saved = await saver.flush()
    const result: IntakeResult = saved
      ? await sendIntake(programme).catch(() => ({ ok: false, error: "not_sent" }))
      : { ok: false, error: "not_saved" }
    if (result.ok) {
      newest = null
      router.push("/app/program")
      return
    }
    setSending(false)
    setError(result.error)
  }

  // From what is on the page, not from the last save: that is a moment behind.
  const missing = missingIn(answers, {
    cv: Boolean(intake.cv),
    linkedin: Boolean(intake.linkedin),
    read: Boolean(intake.cv && intake.linkedin) && !intake.toRead,
  })
  const incomplete = new Set(missing.map((m) => m.step))
  // Before Lynx has read, nobody knows whether there are questions.
  if (missing.some((m) => m.field === "read")) incomplete.add("questions")
  if (incomplete.size) incomplete.add("send")
  const filledByLynx = (content: React.ReactNode) =>
    !intake.cv || !intake.linkedin || intake.toRead ? (
      <ReadingNotice reading={reading} before={before} onRead={(alone) => void read(alone)} />
    ) : (
      content
    )
  const next = STEPS[STEPS.indexOf(step) + 1]
  const previous = STEPS[STEPS.indexOf(step) - 1]

  return (
    <MissingContext.Provider value={missing}>
      <div className="flex flex-col gap-gap-md">
        <StepRail current={step} incomplete={incomplete} onOpen={open} />
        <div className="flex max-w-4xl flex-col gap-gap-md">
          <div className="flex flex-col gap-2">
            <h2
              id="step-heading"
              tabIndex={-1}
              className="scroll-mt-36 text-heading text-text-primary outline-none"
            >
              {INTAKE_STEPS[step]}
            </h2>
            <p className="max-w-[62ch] text-body text-text-secondary">{LEDES[step]}</p>
          </div>

          {step === "documents" ? (
            <DocumentsStep
              intake={intake}
              cv={cv}
              cvTrouble={props.cvTrouble}
              linkedin={linkedin}
            />
          ) : step === "about" ? (
            <AboutStep about={answers.about} onChange={(about) => change({ about })} />
          ) : step === "targets" ? (
            <TargetsStep answers={answers} onChange={change} />
          ) : step === "jobs" ? (
            filledByLynx(<JobsStep jobs={answers.jobs} onChange={(jobs) => change({ jobs })} />)
          ) : step === "questions" ? (
            filledByLynx(
              answers.questions.length ? (
                <QuestionsStep
                  questions={answers.questions}
                  onChange={(questions) =>
                    change({
                      questions: questions.map(({ id, answer, skipped }) => ({
                        ...{ id, answer, skipped },
                      })),
                    })
                  }
                />
              ) : (
                <p className="text-body text-text-primary">
                  There are no open questions: your documents cover what we need.
                </p>
              )
            )
          ) : (
            <SendStep
              missing={missing}
              notes={answers.about.notes}
              onNotes={(notes) => change({ about: { ...answers.about, notes } })}
              again={Boolean(intake.submittedAt)}
              sending={sending}
              error={error}
              onSend={() => void send()}
              onOpen={open}
            />
          )}

          <div className="flex items-center gap-gap-sm border-t border-border bg-background py-4 md:sticky md:bottom-0">
            {next ? <Button onClick={() => open(next)}>Continue</Button> : null}
            {previous ? (
              <Button variant="heroSecondary" onClick={() => open(previous)}>
                Back
              </Button>
            ) : null}
            <p
              role="status"
              className={cn(
                "text-small",
                saving === "failed" ? "text-error" : "text-text-secondary"
              )}
            >
              {SAVE_TEXT[saving]}
            </p>
          </div>
        </div>
      </div>
    </MissingContext.Provider>
  )
}

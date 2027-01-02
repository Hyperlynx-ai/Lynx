"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, type FormEvent } from "react"

import { Button } from "@lynx/ui/components/button"
import { Checkbox } from "@lynx/ui/components/checkbox"
import { Notice } from "@lynx/ui/components/notice"

import { saveConsents } from "@/lib/candidate/actions"
import { startIntake } from "@/lib/intake/actions"
import { intakeError } from "@/lib/intake/errors"

/**
 * The three choices before the form (ADR 0017): preparing the results with AI
 * (needed), being found by recruiters, and hearing about other services. The
 * wording is INTAKE_CONSENT_VERSION in @lynx/shared/intake.
 */
export function StartForm(props: {
  programme: string
  recruiters: { visible: boolean; contact: boolean }
}) {
  const router = useRouter()
  const [processing, setProcessing] = useState(false)
  const [visible, setVisible] = useState(props.recruiters.visible)
  const [mayContact, setMayContact] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError(null)
    const shared =
      visible === props.recruiters.visible
        ? { ok: true as const }
        : await saveConsents({
            visibleToRecruiters: visible,
            showContactToRecruiters: visible && props.recruiters.contact,
          })
    const result = shared.ok ? await startIntake(props.programme, mayContact) : shared
    if (result.ok) return router.push("/app/program/form")
    setPending(false)
    setError(result.error)
  }

  return (
    <form onSubmit={onSubmit} className="flex max-w-3xl flex-col gap-gap-md">
      <Checkbox
        label="Prepare my results from my answers and documents"
        description="Needed for the programme. Lynx, our AI, reads your CV, your LinkedIn profile, the job postings and your answers about your work, and drafts your three CVs, your LinkedIn document and your 90-day plan. People on our team check each of them before you get it. Your passport name, nationality, phone number and pay from this form go to our team only, not to the AI."
        checked={processing}
        onChange={(e) => setProcessing(e.target.checked)}
      />
      <Checkbox
        label="Let approved recruiters find my profile"
        description="Your choice. Recruiters are checked by Hyperlynx before they get access. They see your profile, your CV and your interview results. You can change this in Settings."
        checked={visible}
        onChange={(e) => setVisible(e.target.checked)}
      />
      <Checkbox
        label="Tell me about other Hyperlynx services"
        description="Your choice. Now and then, by email, phone or WhatsApp. You can change this here later."
        checked={mayContact}
        onChange={(e) => setMayContact(e.target.checked)}
      />
      <p className="text-body text-text-secondary">
        You can download your data on your profile page, and delete your account in{" "}
        <Link
          href="/app/settings"
          className="text-text-primary underline underline-offset-4 transition-colors duration-200 ease-standard hover:text-text-secondary"
        >
          Settings
        </Link>
        .
      </p>
      {error ? <Notice tone="error">{intakeError(error)}</Notice> : null}
      <Button type="submit" className="self-start" disabled={!processing || pending}>
        {pending ? "Opening your form" : "Start the form"}
      </Button>
    </form>
  )
}

"use client"

import Link from "next/link"
import { useId, useState, useTransition, type FormEvent } from "react"

import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"
import { Select } from "@lynx/ui/components/select"

import { inviteToApply } from "@/lib/recruiter/profile-actions"

type Job = { id: string; title: string }

const ERRORS: Record<string, string> = {
  job_not_open: "That job isn't open any more. Pick another.",
  already_applied: "They already applied for that job: find them under its applicants.",
  already_invited: "They're already invited to that job.",
  invite_limit: "You've sent 50 invitations in the last 24 hours. Try again tomorrow.",
  not_found: "This candidate can't be invited any more.",
}

/**
 * "Invite to apply" on a candidate's profile (6.3, ADR 0014): pick one of the
 * company's open jobs; the candidate gets an in-app notification with a link
 * to it. No message text: the job speaks for itself.
 */
export function InviteToApply({
  candidateId,
  name,
  jobs,
  excluded,
}: {
  candidateId: string
  name: string
  /** The company's open jobs. */
  jobs: Job[]
  /** Jobs they're already invited to or applied for. */
  excluded: string[]
}) {
  const [sent, setSent] = useState<Job[]>([])
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const selectId = useId()
  const left = jobs.filter((j) => !excluded.includes(j.id) && !sent.some((s) => s.id === j.id))
  const [jobId, setJobId] = useState(left[0]?.id ?? "")

  function submit(event: FormEvent) {
    event.preventDefault()
    const job = left.find((j) => j.id === jobId)
    if (!job) return
    setError(null)
    start(async () => {
      const result = await inviteToApply(candidateId, job.id)
      if (result.ok) {
        setSent((s) => [...s, job])
        setJobId(left.find((j) => j.id !== job.id)?.id ?? "")
      } else setError(ERRORS[result.error] ?? "The invitation didn't go out. Try again.")
    })
  }

  return (
    <div className="flex flex-col gap-gap-sm">
      {sent.map((job) => (
        <Notice key={job.id} tone="success" title={`Invited to ${job.title}`}>
          {name} gets a notification with a link to the job.
        </Notice>
      ))}
      {jobs.length === 0 ? (
        <p className="text-body text-text-secondary">
          You have no open jobs.{" "}
          <Link
            href="/recruiter/jobs"
            className="text-text-primary underline-offset-4 hover:underline"
          >
            Publish a job
          </Link>{" "}
          to invite {name}.
        </p>
      ) : left.length === 0 ? (
        <p className="text-body text-text-secondary">
          {name} is invited to, or applied for, all your open jobs.
        </p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-gap-sm">
          <div className="flex flex-col gap-2">
            <label htmlFor={selectId} className="text-label text-text-primary">
              Job
            </label>
            <Select id={selectId} value={jobId} onChange={(e) => setJobId(e.target.value)}>
              {left.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.title}
                </option>
              ))}
            </Select>
          </div>
          <Button type="submit" variant="heroPrimary" disabled={pending || !jobId}>
            {pending ? "Inviting..." : "Invite to apply"}
          </Button>
          {error ? (
            <p role="alert" className="text-small text-error">
              <span className="font-mono">!</span> {error}
            </p>
          ) : null}
        </form>
      )}
    </div>
  )
}

"use client"

import { Plus } from "lucide-react"
import { useState } from "react"

import type { IntakeJob } from "@lynx/shared/intake"
import { Button } from "@lynx/ui/components/button"
import { Panel } from "@lynx/ui/components/panel"

import { LongField, TextField } from "./fields"

const MAX_JOBS = 20

const LONG = [
  {
    field: "scope",
    label: "What you were responsible for",
    hint: "How big it was: money, people, clients, countries or volume.",
  },
  {
    field: "team",
    label: "Who you led, trained or worked with (optional)",
    hint: "How many people, and in which roles.",
  },
  {
    field: "tools",
    label: "Tools and systems you used (optional)",
    hint: "For example: SAP, Excel, Salesforce, a patient record system.",
  },
  {
    field: "results",
    label: "Your best result",
    hint: "What changed because of you, before and after. A number helps if you have one; an estimate is fine if you say so.",
  },
] as const

/** Every job they held, filled in from their documents, to check and complete. */
export function JobsStep(props: { jobs: IntakeJob[]; onChange: (jobs: IntakeJob[]) => void }) {
  const { jobs } = props
  const [removing, setRemoving] = useState<string | null>(null)
  const set = (key: string, change: Partial<IntakeJob>) =>
    props.onChange(jobs.map((job) => (job.key === key ? { ...job, ...change } : job)))
  const add = () =>
    props.onChange([
      ...jobs,
      {
        ...{ key: crypto.randomUUID(), title: "", company: "", location: "", start: "", end: "" },
        ...{ scope: "", team: "", tools: "", results: "" },
      },
    ])

  return (
    <div className="flex flex-col gap-gap-md">
      {jobs.map((job, i) => {
        const name = [job.title, job.company].filter((t) => t.trim()).join(", ") || `Job ${i + 1}`
        const text = (field: keyof IntakeJob, label: string, hint?: string) => (
          <TextField
            id={`${job.key}-${field}`}
            label={label}
            hint={hint}
            value={job[field]}
            onChange={(value) => set(job.key, { [field]: value })}
            max={field === "start" || field === "end" ? 60 : 200}
          />
        )
        return (
          <Panel key={job.key} aria-label={name} className="flex flex-col gap-gap-md">
            <div className="flex flex-wrap items-start justify-between gap-gap-sm">
              <h3 className="min-w-0 text-heading [overflow-wrap:anywhere] text-text-primary">
                {name}
              </h3>
              {removing === job.key ? (
                <span className="flex gap-4">
                  <Button
                    variant="link"
                    onClick={() => {
                      setRemoving(null)
                      props.onChange(jobs.filter((other) => other.key !== job.key))
                    }}
                  >
                    Remove this job
                  </Button>
                  <Button
                    variant="link"
                    className="text-text-secondary"
                    onClick={() => setRemoving(null)}
                  >
                    Keep
                  </Button>
                </span>
              ) : (
                <Button
                  variant="link"
                  className="text-text-secondary hover:text-text-primary"
                  aria-label={`Remove ${name}`}
                  onClick={() => setRemoving(job.key)}
                >
                  Remove
                </Button>
              )}
            </div>
            <div className="grid gap-gap-md md:grid-cols-2">
              {text("title", "Job title")}
              {text("company", "Company")}
              {text("start", "From", "For example: Mar 2022")}
              {text("end", "Until", "For example: Jun 2024, or Present")}
              {text("location", "Place (optional)")}
            </div>
            {LONG.map(({ field, label, hint }) => (
              <LongField
                key={field}
                id={`${job.key}-${field}`}
                // Only the last two jobs need the details.
                label={i >= 2 && !label.endsWith("(optional)") ? `${label} (optional)` : label}
                hint={hint}
                rows={3}
                value={job[field]}
                onChange={(value) => set(job.key, { [field]: value })}
                max={3000}
              />
            ))}
          </Panel>
        )
      })}
      {jobs.length < MAX_JOBS ? (
        <Button variant="heroSecondary" className="self-start" onClick={add}>
          <Plus aria-hidden="true" className="size-4" />
          Add a job
        </Button>
      ) : null}
    </div>
  )
}

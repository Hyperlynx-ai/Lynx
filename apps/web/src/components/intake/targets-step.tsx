"use client"

import {
  START_WITHIN,
  type IntakeAnswers,
  type IntakeGoals,
  type IntakeTarget,
} from "@lynx/shared/intake"
import { Panel } from "@lynx/ui/components/panel"

import { ChoiceField, LongField, NumberField, TextField } from "./fields"

type Part = Pick<IntakeAnswers, "targets" | "mainTarget" | "goals">

/** The three jobs the CVs are written for, and what the customer hopes for. */
export function TargetsStep(props: { answers: Part; onChange: (part: Partial<Part>) => void }) {
  const { targets, mainTarget, goals } = props.answers
  const setTarget = (i: number, change: Partial<IntakeTarget>) =>
    props.onChange({ targets: targets.map((t, n) => (n === i ? { ...t, ...change } : t)) })
  const goal = <K extends keyof IntakeGoals>(key: K) => ({
    id: key,
    value: goals[key],
    onChange: (value: IntakeGoals[K]) => props.onChange({ goals: { ...goals, [key]: value } }),
  })

  return (
    <div className="flex flex-col gap-gap-lg">
      <div className="flex flex-col gap-gap-md">
        {targets.map((target, i) => (
          <Panel key={i} aria-labelledby={`target-${i}`} className="flex flex-col gap-gap-md">
            <div className="flex flex-wrap items-center justify-between gap-gap-sm">
              <h3 id={`target-${i}`} className="text-heading text-text-primary">
                Job {i + 1}
              </h3>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-body text-text-primary">
                <input
                  type="radio"
                  name="mainTarget"
                  className="size-4"
                  checked={mainTarget === i}
                  onChange={() => props.onChange({ mainTarget: i })}
                />
                My first choice
              </label>
            </div>
            <div className="grid gap-gap-md md:grid-cols-2">
              <TextField
                id={`title-${i}`}
                label="Job title"
                value={target.title}
                onChange={(title) => setTarget(i, { title })}
                max={200}
              />
              <TextField
                id={`company-${i}`}
                label="Company (optional)"
                value={target.company}
                onChange={(company) => setTarget(i, { company })}
                max={200}
              />
            </div>
            <LongField
              id={`posting-${i}`}
              label="Text of the job posting"
              hint="Copy the whole text from the job's page, with its tasks and requirements."
              rows={8}
              value={target.posting}
              onChange={(posting) => setTarget(i, { posting })}
              max={15_000}
            />
            <TextField
              id={`link-${i}`}
              label="Link to the posting (optional)"
              value={target.link}
              onChange={(link) => setTarget(i, { link })}
              max={1000}
              type="url"
            />
            <LongField
              id={`fit-${i}`}
              label="Why this job suits you (optional)"
              rows={3}
              value={target.fit}
              onChange={(fit) => setTarget(i, { fit })}
              max={3000}
            />
          </Panel>
        ))}
      </div>
      <section aria-labelledby="goals" className="flex flex-col gap-gap-md">
        <h3 id="goals" className="text-heading text-text-primary">
          Your search
        </h3>
        <div className="grid gap-gap-md md:grid-cols-2">
          <TextField
            {...goal("targetPackage")}
            label="Pay you're aiming for"
            hint="For example: AED 12,000 a month"
            max={200}
          />
          <TextField
            {...goal("currentPackage")}
            label="Your pay now (optional)"
            hint="Only for our team"
            max={200}
          />
          <ChoiceField
            {...goal("startWithin")}
            label="When you want to start"
            options={START_WITHIN}
          />
        </div>
        <fieldset className="grid gap-gap-md md:grid-cols-3">
          <legend className="mb-gap-sm text-body text-text-secondary">
            Your last three months, as well as you remember (optional)
          </legend>
          <NumberField {...goal("applications")} label="Applications sent" max={9999} />
          <NumberField {...goal("replies")} label="Replies from employers" max={9999} />
          <NumberField {...goal("interviews")} label="Interviews" max={9999} />
        </fieldset>
      </section>
    </div>
  )
}

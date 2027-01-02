"use client"

import { createContext, useContext, useState } from "react"

import type { Missing } from "@lynx/shared/intake"
import { Field } from "@lynx/ui/components/field"
import { Input } from "@lynx/ui/components/input"
import { Select } from "@lynx/ui/components/select"
import { Textarea } from "@lynx/ui/components/textarea"

/** What is still missing, so that a field can say what is wrong with its text. */
export const MissingContext = createContext<Missing[]>([])

/**
 * A field that was filled in but can't be used yet explains itself once it is
 * left. Empty fields stay quiet: "Check and send" lists them.
 */
function useProblem(id: string, value: string) {
  const [left, setLeft] = useState(false)
  const missing = useContext(MissingContext)
  const found = left && value.trim() ? missing.find((m) => m.field === id) : undefined
  return { problem: found?.text, onFocus: () => setLeft(false), onBlur: () => setLeft(true) }
}

type Shared = { id: string; label: string; hint?: React.ReactNode; className?: string }
const describedBy = (id: string, hint: unknown, problem: unknown) =>
  problem ? `${id}-error` : hint ? `${id}-hint` : undefined

export function TextField(
  props: Shared & {
    value: string
    onChange: (value: string) => void
    max: number
    type?: "text" | "tel" | "url"
    autoComplete?: string
    placeholder?: string
  }
) {
  const { problem, ...focus } = useProblem(props.id, props.value)
  return (
    <Field
      htmlFor={props.id}
      label={props.label}
      hint={props.hint}
      error={problem}
      className={props.className}
    >
      <Input
        id={props.id}
        type={props.type === "url" ? "text" : props.type}
        inputMode={props.type === "url" ? "url" : undefined}
        value={props.value}
        maxLength={props.max}
        autoComplete={props.autoComplete ?? "off"}
        placeholder={props.placeholder}
        aria-invalid={problem ? true : undefined}
        aria-describedby={describedBy(props.id, props.hint, problem)}
        onChange={(e) => props.onChange(e.target.value)}
        {...focus}
      />
    </Field>
  )
}

export function LongField(
  props: Shared & {
    value: string
    onChange: (value: string) => void
    max: number
    rows?: number
    placeholder?: string
  }
) {
  const { problem, ...focus } = useProblem(props.id, props.value)
  return (
    <Field
      htmlFor={props.id}
      label={props.label}
      hint={props.hint}
      error={problem}
      className={props.className}
    >
      <Textarea
        id={props.id}
        rows={props.rows ?? 4}
        value={props.value}
        maxLength={props.max}
        placeholder={props.placeholder}
        aria-invalid={problem ? true : undefined}
        aria-describedby={describedBy(props.id, props.hint, problem)}
        onChange={(e) => props.onChange(e.target.value)}
        {...focus}
      />
    </Field>
  )
}

/** A whole number (or halves, with `step`); empty means not answered. */
export function NumberField(
  props: Shared & {
    value: number | null
    onChange: (value: number | null) => void
    max: number
    step?: number
  }
) {
  // What is typed, so that "4." on the way to "4.5" stays as it is.
  const [text, setText] = useState(props.value === null ? "" : String(props.value))
  const step = props.step ?? 1
  return (
    <Field htmlFor={props.id} label={props.label} hint={props.hint} className={props.className}>
      <Input
        id={props.id}
        type="number"
        inputMode={step < 1 ? "decimal" : "numeric"}
        min={0}
        max={props.max}
        step={step}
        value={text}
        aria-describedby={describedBy(props.id, props.hint, false)}
        onChange={(e) => {
          setText(e.target.value)
          const number = Number.parseFloat(e.target.value)
          const nearest = Math.round(number / step) * step
          props.onChange(Number.isFinite(number) ? Math.min(props.max, Math.max(0, nearest)) : null)
        }}
        onBlur={() => setText(props.value === null ? "" : String(props.value))}
      />
    </Field>
  )
}

export function ChoiceField<T extends string>(
  props: Shared & {
    value: T | null
    options: Record<T, string>
    onChange: (value: T | null) => void
  }
) {
  return (
    <Field htmlFor={props.id} label={props.label} hint={props.hint} className={props.className}>
      <Select
        id={props.id}
        value={props.value ?? ""}
        aria-describedby={describedBy(props.id, props.hint, false)}
        onChange={(e) => props.onChange((e.target.value as T) || null)}
      >
        <option value="">Choose one</option>
        {(Object.entries(props.options) as [T, string][]).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </Select>
    </Field>
  )
}

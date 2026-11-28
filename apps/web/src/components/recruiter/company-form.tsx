"use client"

import { useRouter } from "next/navigation"
import { useState, type FormEvent } from "react"

import { COUNTRIES } from "@lynx/shared/candidate"
import { CompanyInput, domainsMatch, websiteDomain } from "@lynx/shared/recruiter"
import { Button } from "@lynx/ui/components/button"
import { Field } from "@lynx/ui/components/field"
import { Input } from "@lynx/ui/components/input"
import { Notice } from "@lynx/ui/components/notice"
import { Select } from "@lynx/ui/components/select"
import { Textarea } from "@lynx/ui/components/textarea"

import { createCompany, updateCompany } from "@/lib/recruiter/actions"

export type CompanyFormValues = {
  name: string
  website: string
  country: string | null
  about: string | null
}

type FieldName = keyof CompanyFormValues

const MESSAGES: Record<FieldName, string> = {
  name: "Enter the company's name (up to 120 characters).",
  website: "Use the company's website address, like acme.com.",
  country: "Choose a country from the list.",
  about: "Keep it under 1,000 characters.",
}

const ERRORS: Record<string, string> = {
  domain_taken:
    "A company with your email domain is already on Hyperlynx. Ask a colleague there for an invite link.",
  already_member: "You already belong to a company.",
  work_email_required: "Company accounts need a work email address.",
  website_locked:
    "The website can't change after approval. Ask the Hyperlynx team if your company moved.",
}

const SORTED_COUNTRIES = Object.entries(COUNTRIES).sort((a, b) => a[1].localeCompare(b[1]))

/**
 * The company's name, website, headquarters and a short description. Creates
 * the company in onboarding, edits it on the company page.
 */
export function CompanyForm({
  mode,
  initial,
  emailDomain,
  websiteLocked = false,
}: {
  mode: "create" | "edit"
  initial: CompanyFormValues
  /** The recruiter's work-email domain, for the live domain check. */
  emailDomain: string
  websiteLocked?: boolean
}) {
  const router = useRouter()
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [saved, setSaved] = useState(false)

  const set = <K extends FieldName>(key: K, value: CompanyFormValues[K]) => {
    setSaved(false)
    setValues((v) => ({ ...v, [key]: value }))
  }

  const domain = websiteDomain(values.website)
  const check = !domain
    ? `We check it against your work email (${emailDomain}).`
    : domainsMatch(emailDomain, domain)
      ? `Matches your work email (${emailDomain}).`
      : `Your work email is on ${emailDomain}, not ${domain}. That's fine for groups and agencies; the Hyperlynx team checks it.`

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)
    setSaved(false)
    const parsed = CompanyInput.safeParse({
      ...values,
      about: values.about?.trim() || null,
    })
    if (!parsed.success) {
      const next: Partial<Record<FieldName, string>> = {}
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as FieldName
        next[key] ??= MESSAGES[key] ?? issue.message
      }
      setErrors(next)
      return
    }
    setErrors({})
    setPending(true)
    const result =
      mode === "create" ? await createCompany(parsed.data) : await updateCompany(parsed.data)
    setPending(false)
    if (!result.ok) {
      setFormError(ERRORS[result.error] ?? "We couldn't save the company. Try again.")
      return
    }
    if (mode === "create") {
      router.push("/recruiter")
      return
    }
    setSaved(true)
    router.refresh()
  }

  const describedBy = (name: FieldName, hint = false) =>
    errors[name] ? `company-${name}-error` : hint ? `company-${name}-hint` : undefined

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-3xl flex-col gap-gap-md">
      <Field htmlFor="company-name" label="Company name" error={errors.name}>
        <Input
          id="company-name"
          value={values.name}
          onChange={(e) => set("name", e.target.value)}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={describedBy("name")}
          maxLength={120}
          autoComplete="organization"
          required
        />
      </Field>
      <Field
        htmlFor="company-website"
        label="Website"
        hint={websiteLocked ? "Fixed after approval." : check}
        error={errors.website}
      >
        <Input
          id="company-website"
          value={values.website}
          onChange={(e) => set("website", e.target.value)}
          aria-invalid={Boolean(errors.website)}
          aria-describedby={describedBy("website", true)}
          placeholder="acme.com"
          inputMode="url"
          autoComplete="url"
          spellCheck={false}
          maxLength={300}
          readOnly={websiteLocked}
          required
        />
      </Field>
      <Field htmlFor="company-country" label="Headquarters" error={errors.country}>
        <Select
          id="company-country"
          value={values.country ?? ""}
          onChange={(e) => set("country", e.target.value || null)}
          aria-describedby={describedBy("country")}
        >
          <option value="">Not listed</option>
          {SORTED_COUNTRIES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        htmlFor="company-about"
        label="About the company"
        hint="Optional. Two or three sentences candidates see on your jobs."
        error={errors.about}
      >
        <Textarea
          id="company-about"
          value={values.about ?? ""}
          onChange={(e) => set("about", e.target.value)}
          aria-invalid={Boolean(errors.about)}
          aria-describedby={describedBy("about", true)}
          maxLength={1000}
          rows={4}
        />
      </Field>

      {formError ? (
        <Notice tone="error" title="Not saved">
          {formError}
        </Notice>
      ) : null}
      {saved ? <Notice tone="success">Company saved.</Notice> : null}

      <div>
        <Button type="submit" disabled={pending}>
          {mode === "create"
            ? pending
              ? "Sending for review"
              : "Send for review"
            : pending
              ? "Saving"
              : "Save company"}
        </Button>
      </div>
    </form>
  )
}

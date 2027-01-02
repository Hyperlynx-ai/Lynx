"use client"

import { UAE_STATUSES, WEEKLY_HOURS, type IntakeAbout } from "@lynx/shared/intake"

import { ChoiceField, NumberField, TextField } from "./fields"

export function AboutStep(props: { about: IntakeAbout; onChange: (about: IntakeAbout) => void }) {
  const { about } = props
  const set = <K extends keyof IntakeAbout>(key: K) => ({
    id: key,
    value: about[key],
    onChange: (value: IntakeAbout[K]) => props.onChange({ ...about, [key]: value }),
  })
  return (
    <div className="grid gap-gap-md md:grid-cols-2">
      <TextField
        {...set("passportName")}
        label="Name as in your passport"
        max={200}
        autoComplete="name"
      />
      <TextField {...set("nationality")} label="Nationality" max={200} />
      <TextField
        {...set("phone")}
        label="WhatsApp number"
        hint="With the country code, like +91 98765 43210"
        max={40}
        type="tel"
        autoComplete="tel"
      />
      <TextField
        {...set("city")}
        label="City and country you live in"
        hint="For example: Pune, India"
        max={200}
      />
      <TextField
        {...set("linkedinUrl")}
        label="Address of your LinkedIn profile"
        hint="For example: linkedin.com/in/your-name"
        max={300}
        type="url"
      />
      <ChoiceField {...set("uaeStatus")} label="Visa status in the UAE" options={UAE_STATUSES} />
      <NumberField
        {...set("experienceYears")}
        label="Years of work experience"
        hint="0 if you haven't worked yet"
        max={60}
        step={0.5}
      />
      <NumberField
        {...set("noticeDays")}
        label="Notice period in days"
        hint="0 if you can start at once"
        max={730}
      />
      <ChoiceField
        {...set("weeklyHours")}
        label="Hours a week for your job search"
        hint="Your 90-day plan is made to fit them"
        options={WEEKLY_HOURS}
      />
    </div>
  )
}

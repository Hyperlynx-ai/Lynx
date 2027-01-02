import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"

import { IntakeForm } from "@/components/intake/intake-form"
import { requireRole } from "@/lib/auth/require-role"
import { getMemberships } from "@/lib/customers/api"
import { listCvs } from "@/lib/cv/api"
import { getIntake } from "@/lib/intake/api"

export const metadata: Metadata = { title: "Your form" }

export default async function IntakeFormPage() {
  const user = await requireRole("candidate", "/app/program/form")
  const [programme] = await getMemberships()
  if (!programme) redirect("/app")
  const [intake, cvs] = await Promise.all([getIntake(programme.id), listCvs()])
  // Not started yet, or sent: the programme's page says what comes next.
  if (intake === null || (intake && intake.stage !== "form")) redirect("/app/program")

  return (
    <div className="flex flex-col gap-gap-md">
      <Headline
        as="h1"
        size="title"
        title="Your form"
        lede={`For your ${programme.name}. It is saved while you type.`}
      />
      {intake ? (
        <IntakeForm
          programme={programme.id}
          userId={user.id}
          initial={intake}
          cvTrouble={Boolean(cvs?.[0] && !["parsed", "parsing"].includes(cvs[0].status))}
        />
      ) : (
        <Notice tone="error" title="Couldn't load your form">
          The server didn&apos;t answer. Refresh the page in a moment: what you typed is saved.
        </Notice>
      )}
    </div>
  )
}

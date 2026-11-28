import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { Panel } from "@lynx/ui/components/panel"

import { CompanyForm } from "@/components/recruiter/company-form"
import { getRecruiterMe } from "@/lib/recruiter/api"

export const metadata: Metadata = { title: "Set up your company" }

/** First step for a new recruiter: create the company, or find out who to ask for an invite. */
export default async function RecruiterOnboardingPage() {
  const me = await getRecruiterMe()
  if (me?.company) redirect("/recruiter")

  return (
    <div className="flex max-w-3xl flex-col gap-gap-lg">
      <Headline
        as="h1"
        size="title"
        title="Set up your company"
        lede="Tell us who you hire for. The Hyperlynx team reviews every company before its jobs go live."
      />
      {!me ? (
        <Notice tone="error" title="Couldn't load your account">
          The service didn&apos;t answer. Try again in a moment.
        </Notice>
      ) : me.domainTakenBy ? (
        <Notice title={`${me.domainTakenBy} is already on Hyperlynx`}>
          Recruiters with an @{me.emailDomain} email join through an invite link. Ask a colleague
          who manages {me.domainTakenBy} on Hyperlynx to send you one, then open it while signed in.
        </Notice>
      ) : (
        <Panel className="flex flex-col gap-gap-md">
          <p className="text-body text-text-secondary">
            While the team reviews it, you can invite colleagues and get your company page ready.
            The result shows on your home page.
          </p>
          <CompanyForm
            mode="create"
            emailDomain={me.emailDomain}
            initial={{ name: "", website: me.emailDomain, country: null, about: null }}
          />
        </Panel>
      )}
    </div>
  )
}

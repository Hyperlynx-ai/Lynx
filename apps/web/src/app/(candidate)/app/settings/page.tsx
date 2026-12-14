import type { Metadata } from "next"

import Link from "next/link"

import { Notice } from "@lynx/ui/components/notice"
import { Panel } from "@lynx/ui/components/panel"

import { AccountSettings } from "@/components/account-settings"
import { ConsentsForm } from "@/components/candidate/consents-form"
import { EmailPanel } from "@/components/emails/email-panel"
import { getSessionUser } from "@/lib/auth/session"
import { type CandidateResponse, getCandidate } from "@/lib/candidate/api"

export const metadata: Metadata = { title: "Settings" }

export default async function CandidateSettings() {
  const [user, data] = await Promise.all([getSessionUser(), getCandidate()])
  const candidate = data?.candidate
  return (
    <AccountSettings email={user?.email ?? ""}>
      {candidate ? (
        <Panel className="flex flex-col gap-gap-md">
          <div>
            <h2 className="text-label text-text-primary">Privacy</h2>
            <p className="mt-1 text-body text-text-secondary">Who can see your profile.</p>
          </div>
          <SearchListing search={data?.search ?? null} />
          <ConsentsForm
            submitLabel="Save choices"
            initial={{
              visibleToRecruiters: candidate.visibleToRecruiters,
              showContactToRecruiters: candidate.showContactToRecruiters,
              jobAlerts: candidate.jobAlerts,
              newsletter: candidate.newsletter,
            }}
          />
        </Panel>
      ) : null}
      <EmailPanel />
    </AccountSettings>
  )
}

/** Where the candidate stands in recruiter search (6.1, 6.2), while they are visible. */
function SearchListing({ search }: { search: CandidateResponse["search"] }) {
  if (!search) return null
  if (search.listed) {
    return (
      <Notice tone="success" title="Recruiters can find you in search">
        Recruiters at approved companies see your first name and initial, your profile and the
        skills from your CV.
        {search.updating ? " Lynx is adding your latest changes; this takes a few hours." : ""}
      </Notice>
    )
  }
  if (search.updating) {
    return (
      <Notice title="Lynx is adding you to recruiter search">
        This takes a few hours after you choose to be visible.
      </Notice>
    )
  }
  return (
    <Notice title="Add a CV so recruiters can find you">
      Recruiters search the profiles of candidates with a CV Lynx has read.{" "}
      <Link href="/app/cv" className="text-text-primary underline-offset-4 hover:underline">
        Upload your CV
      </Link>
    </Notice>
  )
}

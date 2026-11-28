import type { Metadata } from "next"

import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"

import { HomeTile } from "@/components/home-tile"
import { getSessionUser } from "@/lib/auth/session"
import { requireCompany } from "@/lib/recruiter/api"

export const metadata: Metadata = { title: "Recruiter home" }

export default async function RecruiterHome() {
  const [user, me] = await Promise.all([getSessionUser(), requireCompany()])
  const firstName = user?.fullName?.split(" ")[0]
  const company = me?.company

  return (
    <div className="flex max-w-5xl flex-col gap-gap-lg">
      <Headline
        as="h1"
        size="title"
        title={firstName ? `Welcome, ${firstName}` : "Welcome"}
        lede={
          company
            ? `Hiring for ${company.name} on Hyperlynx.`
            : "Your company and your hiring on Hyperlynx."
        }
      />
      {!company ? (
        <Notice tone="error" title="Couldn't load your company">
          The service didn&apos;t answer. Try again in a moment.
        </Notice>
      ) : (
        <>
          {company.status === "pending" ? (
            <Notice title={`${company.name} is waiting for approval`}>
              The Hyperlynx team checks every company before its jobs go live. Meanwhile you can
              complete your company page and invite colleagues.
            </Notice>
          ) : company.status === "rejected" ? (
            <Notice title={`${company.name} wasn't approved`}>
              {company.reviewNote
                ? `The Hyperlynx team says: ${company.reviewNote}`
                : "The Hyperlynx team couldn't confirm the company."}{" "}
              Update your company details if something was wrong; the team can review it again.
            </Notice>
          ) : null}
          <ul className="grid gap-4 md:grid-cols-2">
            <HomeTile
              title="Your company"
              status={`${company.name} · ${
                company.status === "approved"
                  ? "Approved and affiliated with Hyperlynx"
                  : company.status === "pending"
                    ? "Pending review"
                    : "Not approved"
              }`}
              href="/recruiter/company"
              action={me?.role === "admin" ? "Manage your company" : "See your company"}
            />
            <HomeTile
              title="Colleagues"
              status={
                me?.role === "admin"
                  ? "Invite recruiters with an @" + company.emailDomain + " email."
                  : "Your company admin invites colleagues."
              }
              href="/recruiter/company#colleagues"
              action={me?.role === "admin" ? "Invite colleagues" : "See colleagues"}
            />
          </ul>
        </>
      )}
    </div>
  )
}

import type { Metadata } from "next"

import { COUNTRIES } from "@lynx/shared/candidate"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { Panel } from "@lynx/ui/components/panel"

import { InvitePanel, MemberList } from "@/components/recruiter/colleagues"
import { CompanyForm } from "@/components/recruiter/company-form"
import { CompanyLogo } from "@/components/recruiter/company-logo"
import { CompanyStatusBadges } from "@/components/recruiter/company-status"
import { LogoUpload } from "@/components/recruiter/logo-upload"
import { getCompanyDetails } from "@/lib/recruiter/api"

export const metadata: Metadata = { title: "Your company" }

export default async function RecruiterCompanyPage() {
  const data = await getCompanyDetails()
  if (!data) {
    return (
      <div className="flex max-w-5xl flex-col gap-gap-lg">
        <Headline as="h1" size="title" title="Your company" />
        <Notice tone="error" title="Couldn't load your company">
          The service didn&apos;t answer. Try again in a moment.
        </Notice>
      </div>
    )
  }
  const { company, role, members, invites } = data
  const isAdmin = role === "admin"
  const country = company.country
    ? (COUNTRIES[company.country as keyof typeof COUNTRIES] ?? company.country)
    : null

  return (
    <div className="flex max-w-5xl flex-col gap-gap-lg">
      <div className="flex flex-col gap-gap-sm">
        <Headline
          as="h1"
          size="title"
          title={company.name}
          lede={
            isAdmin
              ? "What candidates see about your company, and who recruits for it."
              : "Your company on Hyperlynx. Your company admin edits these details."
          }
        />
        <CompanyStatusBadges status={company.status} isAffiliated={company.isAffiliated} />
      </div>

      <Panel className="flex flex-col gap-gap-md">
        <h2 className="text-heading text-text-primary">Company details</h2>
        {isAdmin ? (
          <CompanyForm
            mode="edit"
            emailDomain={company.emailDomain}
            websiteLocked={company.status === "approved"}
            initial={{
              name: company.name,
              website: company.website,
              country: company.country,
              about: company.about,
            }}
          />
        ) : (
          <div className="flex items-start gap-gap-sm">
            <CompanyLogo name={company.name} logoUrl={company.logoUrl} />
            <dl className="grid min-w-0 gap-x-gap-md gap-y-2 text-body md:grid-cols-[10rem_minmax(0,1fr)]">
              <dt className="text-text-secondary">Website</dt>
              <dd className="[overflow-wrap:anywhere]">
                <a
                  href={company.website}
                  target="_blank"
                  rel="noreferrer"
                  className="text-text-primary underline-offset-4 hover:underline"
                >
                  {company.websiteDomain}
                </a>
              </dd>
              {country ? (
                <>
                  <dt className="text-text-secondary">Headquarters</dt>
                  <dd className="text-text-primary">{country}</dd>
                </>
              ) : null}
              {company.about ? (
                <>
                  <dt className="text-text-secondary">About</dt>
                  <dd className="text-text-primary">{company.about}</dd>
                </>
              ) : null}
            </dl>
          </div>
        )}
      </Panel>

      {isAdmin ? (
        <Panel className="flex flex-col gap-gap-md">
          <h2 className="text-heading text-text-primary">Logo</h2>
          <LogoUpload name={company.name} logoUrl={company.logoUrl} />
        </Panel>
      ) : null}

      <section
        id="colleagues"
        aria-labelledby="colleagues-heading"
        className="flex scroll-mt-24 flex-col gap-gap-md"
      >
        <div className="flex flex-col gap-2">
          <h2 id="colleagues-heading" className="text-heading text-text-primary">
            Colleagues
          </h2>
          <p className="text-body text-text-secondary">
            {new Intl.PluralRules("en-GB").select(members.length) === "one"
              ? "1 recruiter"
              : `${members.length} recruiters`}{" "}
            at {company.name}.{" "}
            {isAdmin
              ? `Invite colleagues with an @${company.emailDomain} email; they join as soon as they open the link.`
              : "Ask your company admin to invite more colleagues."}
          </p>
        </div>
        <MemberList members={members} isAdmin={isAdmin} />
        {isAdmin ? (
          <Panel className="flex flex-col gap-gap-md">
            <h3 className="text-heading text-text-primary">Invite a colleague</h3>
            <InvitePanel invites={invites} emailDomain={company.emailDomain} />
          </Panel>
        ) : null}
      </section>
    </div>
  )
}

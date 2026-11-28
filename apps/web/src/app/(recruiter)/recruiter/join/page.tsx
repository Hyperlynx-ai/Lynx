import type { Metadata } from "next"
import Link from "next/link"

import { EmptyState } from "@lynx/ui/components/states"
import { Headline } from "@lynx/ui/components/headline"
import { Panel } from "@lynx/ui/components/panel"

import { JoinButton } from "@/components/recruiter/join-button"
import { apiFetchAsUser } from "@/lib/api/server"
import { getRecruiterMe } from "@/lib/recruiter/api"

export const metadata: Metadata = { title: "Join your company" }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

type Lookup = {
  companyName: string
  email: string
  state: "open" | "used" | "expired"
  forYou: boolean
}

/** Opening an invite link: join the colleague's company. */
export default async function JoinCompanyPage({ searchParams }: Props) {
  const params = await searchParams
  const token = typeof params.token === "string" ? params.token.trim() : ""
  const [me, res] = await Promise.all([
    getRecruiterMe(),
    token
      ? apiFetchAsUser("/recruiter/invites/lookup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        })
      : null,
  ])
  const invite = res?.ok ? ((await res.json()) as Lookup) : null

  const home = (
    <Link
      href="/recruiter"
      className="border-b border-border py-1 text-label text-text-primary transition-colors duration-200 ease-standard hover:border-accent"
    >
      Go to your home page
    </Link>
  )

  let body: React.ReactNode
  if (!invite) {
    body = (
      <EmptyState
        title="This invite link doesn't work."
        description="Check that you opened the whole link, or ask your colleague for a new one."
        action={home}
      />
    )
  } else if (me?.company) {
    body = (
      <EmptyState
        title={`You're already in ${me.company.name}.`}
        description="A recruiter belongs to one company. Leave it on your company page first to join another."
        action={home}
      />
    )
  } else if (invite.state !== "open") {
    body = (
      <EmptyState
        title={
          invite.state === "used" ? "This invite was already used." : "This invite has expired."
        }
        description={`Ask a colleague at ${invite.companyName} for a new link.`}
      />
    )
  } else if (!invite.forYou) {
    body = (
      <EmptyState
        title={`This invite is for ${invite.email}.`}
        description="Sign out, then sign in or create an account with that address to join."
      />
    )
  } else {
    body = (
      <Panel className="flex flex-col items-start gap-gap-md">
        <p className="text-body text-text-secondary">
          You&apos;ll recruit for {invite.companyName} on Hyperlynx, with the same access as your
          colleagues.
        </p>
        <JoinButton token={token} companyName={invite.companyName} />
      </Panel>
    )
  }

  return (
    <div className="flex max-w-3xl flex-col gap-gap-lg">
      <Headline
        as="h1"
        size="title"
        title={
          invite?.state === "open" && invite.forYou
            ? `Join ${invite.companyName}`
            : "Join your company"
        }
        lede="Colleagues join a company on Hyperlynx with an invite link."
      />
      {body}
    </div>
  )
}

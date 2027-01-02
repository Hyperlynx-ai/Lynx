import type { Metadata } from "next"
import Link from "next/link"

import { Button } from "@lynx/ui/components/button"
import { Headline } from "@lynx/ui/components/headline"
import { Panel } from "@lynx/ui/components/panel"
import { EmptyState } from "@lynx/ui/components/states"

import { JoinButton } from "@/components/academy/join-button"
import { AuthLayout } from "@/components/auth-layout"
import { SignupForm } from "@/components/auth/signup-form"
import { apiFetchAsUser } from "@/lib/api/server"
import { ROLE_HOME } from "@/lib/auth/roles"
import { getSessionUser } from "@/lib/auth/session"
import { getMemberships, type LinkState } from "@/lib/customers/api"

/** The address holds a customer's own key: never in search results or a referrer. */
export const metadata: Metadata = {
  title: "Your place",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

type Props = { params: Promise<{ token: string }> }

/** A customer's personal link: make an account (or use one), and the place is theirs. */
export default async function JoinPage({ params }: Props) {
  const token = decodeURIComponent((await params).token)
  const [user, res] = await Promise.all([
    getSessionUser(),
    apiFetchAsUser("/customers/link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    }),
  ])
  // 400: longer than any link of ours.
  const link: LinkState | null = res.ok
    ? ((await res.json()) as LinkState)
    : res.status === 400
      ? { state: "invalid", programme: null, firstName: null }
      : null
  const programme = link?.programme ?? "programme"
  const here = `/join/${encodeURIComponent(token)}`

  if (link?.state === "open" && !user) {
    return (
      <AuthLayout
        eyebrow={programme}
        title={link.firstName ? `Welcome, ${link.firstName}` : "Welcome"}
        lede="Your place is ready. Create your account to open it."
        points={[
          "Any email address works, also another one than you paid with.",
          "This link is yours alone: it works for one account.",
        ]}
      >
        <div className="flex flex-col gap-gap-md">
          <h2 className="text-label text-text-primary">Create your account</h2>
          <SignupForm
            role="candidate"
            next={here}
            loginHref={`/login?${new URLSearchParams({ next: here })}`}
          />
        </div>
      </AuthLayout>
    )
  }

  const home = user ? (
    <Button asChild variant="heroSecondary">
      <Link href={ROLE_HOME[user.role]}>Go to your home page</Link>
    </Button>
  ) : (
    <Button asChild variant="heroSecondary">
      <Link href="/login">Log in</Link>
    </Button>
  )
  const signOut = (
    <form action="/auth/signout" method="post">
      <Button type="submit" variant="heroSecondary">
        Log out
      </Button>
    </form>
  )
  const mine = user?.role === "candidate" ? await getMemberships() : []

  let body: React.ReactNode
  if (!link) {
    body = (
      <EmptyState
        title="We couldn't check your link just now."
        description="Reload this page in a minute."
      />
    )
  } else if (link.state === "invalid") {
    body = (
      <EmptyState
        title="This link doesn't work."
        description="Check that you opened the whole link. If we sent you a newer one, use that."
        action={home}
      />
    )
  } else if (link.state === "ended") {
    body = (
      <EmptyState
        title="This place was cancelled."
        description="Write to our team if you think that's a mistake."
        action={home}
      />
    )
  } else if (mine.length) {
    body = (
      <EmptyState
        title={`This account has its place in the ${mine[0]!.name}.`}
        description="There is nothing more to do here."
        action={home}
      />
    )
  } else if (link.state === "used") {
    body = (
      <EmptyState
        title="This link was already used."
        description="Log in with the account you opened it with. If that wasn't you, write to our team."
        action={user ? signOut : home}
      />
    )
  } else if (user!.role !== "candidate") {
    body = (
      <EmptyState
        title={`${user!.email} can't take this place.`}
        description="It needs a candidate account. Log out, then open your link again."
        action={signOut}
      />
    )
  } else {
    body = (
      <Panel className="flex flex-col items-start gap-gap-md">
        <p className="text-body [overflow-wrap:anywhere] text-text-secondary">
          You&apos;re logged in as <span className="text-text-primary">{user!.email}</span>. The
          place will belong to this account. To use another one, log out and open your link again.
        </p>
        <JoinButton token={token} />
      </Panel>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-gap-md px-6 py-gap-lg md:px-10">
      <Headline
        as="h1"
        size="title"
        title={link?.state === "open" ? "Your place is ready" : "Your place"}
        lede={link?.programme ?? "The personal link from our team opens your programme."}
      />
      {body}
    </div>
  )
}

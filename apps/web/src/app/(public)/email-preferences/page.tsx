import type { Metadata } from "next"
import Link from "next/link"

import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"

import { EmailLinkChoices } from "@/components/emails/email-choices"
import { openEmailLink } from "@/lib/emails/api"

export const metadata: Metadata = {
  title: "Your emails",
  robots: { index: false },
  // The address holds the link's token: don't pass it to other sites.
  referrer: "no-referrer",
}

type Props = { searchParams: Promise<{ token?: string | string[] }> }

/** Where "Turn off these emails" leads: works without signing in (ADR 0016). */
export default async function EmailPreferencesPage({ searchParams }: Props) {
  const { token } = await searchParams
  const link = typeof token === "string" ? await openEmailLink(token) : "invalid"
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-gap-md px-6 py-gap-lg">
      <Headline
        as="h1"
        size="title"
        title="Your emails"
        lede="Choose what we email you. Changes are saved at once."
      />
      {typeof link === "object" ? (
        <EmailLinkChoices token={token as string} {...link} />
      ) : link === "unavailable" ? (
        <Notice tone="error" title="This page didn't load">
          We couldn&apos;t open your choices. Try again in a moment.
        </Notice>
      ) : (
        <Notice tone="error" title="That link doesn't work">
          Open it again from the email, or{" "}
          <Link href="/login" className="text-text-primary underline-offset-4 hover:underline">
            log in
          </Link>{" "}
          and choose your emails in Settings.
        </Notice>
      )}
    </div>
  )
}

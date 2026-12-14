import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"

import { Button } from "@lynx/ui/components/button"

import { AuthLayout } from "@/components/auth-layout"
import { isEmailLinkType } from "@/lib/auth/redirect"

import { confirmLink } from "./actions"

export const metadata: Metadata = {
  title: "Confirm it's you",
  robots: { index: false },
  // The address holds a one-time token: don't pass it to other sites.
  referrer: "no-referrer",
}

const COPY = {
  email: {
    title: "Confirm your email",
    lede: "One click and your account is ready.",
    action: "Confirm my email",
  },
  recovery: {
    title: "Choose a new password",
    lede: "Continue to set a new password for your account.",
    action: "Continue",
  },
} as const

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

/**
 * Where the links in login emails lead (ADR 0016). The one-time token is used
 * only when the button is pressed, because mail scanners open every link.
 * Supabase's own templates send a `code` instead, which /auth/callback takes.
 */
export default async function ConfirmPage({ searchParams }: Props) {
  const params = new URLSearchParams(
    Object.entries(await searchParams).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string"
    )
  )
  if (params.has("code")) redirect(`/auth/callback?${params}`)

  const type = params.get("type")
  const valid = isEmailLinkType(type) && params.has("token_hash") && !params.has("error")
  const copy = valid ? COPY[type] : null
  const reset = params.get("next") === "/reset-password"

  return (
    <AuthLayout
      eyebrow="Account"
      title={copy?.title ?? "That link doesn't work"}
      lede={copy?.lede ?? "It has expired or was already used."}
    >
      {copy ? (
        <form action={confirmLink}>
          {[...params].map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <Button type="submit" variant="heroPrimary" className="w-full">
            {copy.action}
          </Button>
        </form>
      ) : (
        <div className="flex flex-col gap-gap-md">
          <p className="text-body text-text-secondary">
            {reset
              ? "Ask for a new link and open it within an hour."
              : "If you already confirmed your email, log in. If not, logging in offers you a new link."}
          </p>
          <Button asChild variant="heroPrimary" className="w-full">
            {reset ? (
              <Link href="/forgot-password">Get a new link</Link>
            ) : (
              <Link href={params.get("expect") === "recruiter" ? "/recruiters/login" : "/login"}>
                Log in
              </Link>
            )}
          </Button>
        </div>
      )}
    </AuthLayout>
  )
}

"use client"

import { Check, Copy } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, type FormEvent } from "react"

import { COMPANY_ROLES } from "@lynx/shared/recruiter"
import { Badge } from "@lynx/ui/components/badge"
import { Button } from "@lynx/ui/components/button"
import { Field } from "@lynx/ui/components/field"
import { Input } from "@lynx/ui/components/input"
import { Notice } from "@lynx/ui/components/notice"

import { createInvite, removeMember, revokeInvite, setMemberRole } from "@/lib/recruiter/actions"
import type { CompanyInvite, CompanyMember } from "@/lib/recruiter/api"
import { shortLabel } from "@/lib/text"

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
})

/** The company's recruiters, with admin actions (change role, remove) and "Leave". */
export function MemberList({ members, isAdmin }: { members: CompanyMember[]; isAdmin: boolean }) {
  const router = useRouter()
  const [confirming, setConfirming] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const admins = members.filter((m) => m.role === "admin").length

  async function run(
    userId: string,
    action: () => Promise<{ ok: boolean; error?: string }>,
    after?: string
  ) {
    setError(null)
    setPending(userId)
    const result = await action()
    setPending(null)
    setConfirming(null)
    if (!result.ok) {
      setError(
        result.error === "last_admin"
          ? "Make a colleague company admin first."
          : "That didn't work. Try again."
      )
      return
    }
    if (after) router.push(after)
    else router.refresh()
  }

  return (
    <div className="flex flex-col gap-gap-sm">
      <ul className="border-y border-border">
        {members.map((m) => {
          const label = m.name ?? m.email ?? "Recruiter"
          const canManage = isAdmin && !m.isYou
          return (
            <li
              key={m.userId}
              className="flex flex-col gap-3 border-b border-border-subtle py-4 last:border-b-0 md:flex-row md:items-center md:justify-between"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <p className="flex flex-wrap items-center gap-2 text-label text-text-primary">
                  <span className="[overflow-wrap:anywhere]">{label}</span>
                  {m.isYou ? <span className="text-small text-text-secondary">(you)</span> : null}
                  <Badge>{COMPANY_ROLES[m.role]}</Badge>
                </p>
                {m.email && m.name ? (
                  <p className="text-small [overflow-wrap:anywhere] text-text-secondary">
                    {m.email}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
                {canManage ? (
                  <Button
                    variant="link"
                    disabled={pending === m.userId}
                    onClick={() =>
                      run(m.userId, () =>
                        setMemberRole(m.userId, m.role === "admin" ? "member" : "admin")
                      )
                    }
                  >
                    {m.role === "admin" ? "Make recruiter" : "Make company admin"}
                  </Button>
                ) : null}
                {canManage || m.isYou ? (
                  confirming === m.userId ? (
                    <>
                      <Button
                        variant="link"
                        disabled={pending === m.userId}
                        onClick={() =>
                          run(
                            m.userId,
                            () => removeMember(m.userId),
                            m.isYou ? "/recruiter/onboarding" : undefined
                          )
                        }
                      >
                        {m.isYou ? "Leave the company" : `Remove ${shortLabel(label)}`}
                      </Button>
                      <Button variant="link" onClick={() => setConfirming(null)}>
                        Keep
                      </Button>
                    </>
                  ) : (
                    <Button variant="link" onClick={() => setConfirming(m.userId)}>
                      {m.isYou ? "Leave" : "Remove"}
                    </Button>
                  )
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
      {confirming && members.find((m) => m.userId === confirming)?.isYou ? (
        <p className="text-small text-text-secondary">
          You lose access to the company&apos;s page. To come back, a colleague sends you a new
          invite.
          {isAdmin && admins === 1 && members.length > 1
            ? " Your longest-standing colleague becomes company admin."
            : ""}
        </p>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  )
}

/** Company admins invite colleagues (by email once approved, or with the link) and cancel invites. */
export function InvitePanel({
  invites,
  emailDomain,
}: {
  invites: CompanyInvite[]
  emailDomain: string
}) {
  const router = useRouter()
  const [email, setEmail] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [link, setLink] = useState<{ email: string; url: string; emailed: boolean } | null>(null)
  const [copied, setCopied] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setCopied(false)
    const value = email.trim().toLowerCase()
    if (!value.endsWith(`@${emailDomain}`)) {
      setError(`Invite colleagues with an @${emailDomain} email.`)
      return
    }
    setPending(true)
    const result = await createInvite(value)
    setPending(false)
    if (!result.ok) {
      setError(
        result.error === "already_member"
          ? "They're already in your company."
          : result.error === "other_domain"
            ? `Invite colleagues with an @${emailDomain} email.`
            : "The invite wasn't created. Try again."
      )
      return
    }
    const url = new URL("/recruiter/join", window.location.origin)
    url.searchParams.set("token", result.data.token)
    setLink({ email: value, url: url.toString(), emailed: result.data.emailed })
    setEmail("")
    router.refresh()
  }

  async function copy() {
    if (!link) return
    await navigator.clipboard.writeText(link.url)
    setCopied(true)
  }

  return (
    <div className="flex flex-col gap-gap-md">
      <form
        onSubmit={onSubmit}
        noValidate
        className="flex flex-col gap-gap-sm md:flex-row md:items-start"
      >
        <Field
          htmlFor="invite-email"
          label="Colleague's work email"
          hint={`Same domain as yours: name@${emailDomain}`}
          error={error ?? undefined}
          className="min-w-0 flex-1"
        >
          <Input
            id="invite-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={`name@${emailDomain}`}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "invite-email-error" : "invite-email-hint"}
            autoComplete="off"
            spellCheck={false}
            maxLength={320}
            required
          />
        </Field>
        <Button type="submit" variant="heroSecondary" disabled={pending} className="md:mt-8">
          {pending ? "Inviting…" : "Invite colleague"}
        </Button>
      </form>

      {link ? (
        <Notice
          tone="success"
          title={link.emailed ? `We emailed ${link.email}` : `Invite link for ${link.email}`}
        >
          <span className="flex flex-col gap-gap-sm">
            <span>
              {link.emailed
                ? "The same link is below in case the email doesn't arrive. It works once, for that address, for 14 days. We show it only now."
                : "Send this link yourself; it works once, for that address, for 14 days. We show it only now."}
            </span>
            <span className="flex flex-col items-start gap-gap-sm md:flex-row md:items-center">
              <code className="w-full min-w-0 bg-neutral-tint px-3 py-2 font-mono text-mono [overflow-wrap:anywhere] text-text-primary md:flex-1">
                {link.url}
              </code>
              <Button type="button" variant="heroSecondary" onClick={copy}>
                {copied ? (
                  <Check aria-hidden="true" className="size-4" />
                ) : (
                  <Copy aria-hidden="true" className="size-4" />
                )}
                {copied ? "Copied" : "Copy link"}
              </Button>
            </span>
          </span>
        </Notice>
      ) : null}

      {invites.length ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-label text-text-primary">Open invites</h3>
          <ul className="border-y border-border">
            {invites.map((invite) => (
              <InviteRow key={invite.id} invite={invite} />
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

function InviteRow({ invite }: { invite: CompanyInvite }) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  return (
    <li className="flex flex-col gap-2 border-b border-border-subtle py-3 last:border-b-0 md:flex-row md:items-center md:justify-between">
      <p className="min-w-0 text-body [overflow-wrap:anywhere] text-text-primary">
        {invite.email}
        <span className="ml-2 text-small whitespace-nowrap text-text-secondary">
          Expires <span className="tabular">{dateFormat.format(new Date(invite.expiresAt))}</span>
        </span>
      </p>
      <Button
        variant="link"
        className="self-start md:self-auto"
        disabled={pending}
        onClick={async () => {
          setPending(true)
          await revokeInvite(invite.id)
          setPending(false)
          router.refresh()
        }}
      >
        Cancel invite
      </Button>
    </li>
  )
}

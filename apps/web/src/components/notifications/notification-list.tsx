import Link from "next/link"

import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { EmptyState } from "@lynx/ui/components/states"

import { postedAgo } from "@/components/opportunities/opportunity-card"
import type { Notifications } from "@/lib/applications/api"

import { MarkRead } from "./mark-read"

const capitalize = (text: string | null) => (text ? text[0]!.toUpperCase() + text.slice(1) : null)

/**
 * The notifications page (roadmap 4.3): a ruled list, newest first. Unread
 * ones carry a mint dot during this visit; opening the page marks them read.
 */
export function NotificationList({
  data,
  status,
  lede,
  empty,
}: {
  data: Notifications | null
  status: number
  lede: string
  empty: string
}) {
  return (
    <div className="flex max-w-3xl flex-col gap-gap-md">
      <Headline as="h1" size="title" title="Notifications" lede={lede} />
      {!data ? (
        <Notice tone="error" title="Couldn't load your notifications">
          The service didn&apos;t answer (HTTP {status}). Try again in a moment.
        </Notice>
      ) : data.notifications.length === 0 ? (
        <EmptyState title="Nothing new." description={empty} />
      ) : (
        <>
          {data.unread > 0 ? <MarkRead /> : null}
          <ul className="border-y border-border">
            {data.notifications.map((n) => {
              const body = (
                <>
                  <span className="flex items-start gap-gap-sm">
                    <span
                      aria-hidden="true"
                      className={
                        n.read
                          ? "mt-2 size-1.5 shrink-0"
                          : "mt-2 size-1.5 shrink-0 rounded-pill bg-accent"
                      }
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="text-label [overflow-wrap:anywhere] text-text-primary">
                        {n.read ? null : <span className="sr-only">New: </span>}
                        {n.title}
                      </span>
                      {n.body ? (
                        <span className="text-body [overflow-wrap:anywhere] text-text-secondary">
                          {n.body}
                        </span>
                      ) : null}
                      <span className="text-small text-text-secondary">
                        {capitalize(postedAgo(n.createdAt))}
                      </span>
                    </span>
                  </span>
                </>
              )
              return (
                <li key={n.id} className="border-b border-border-subtle last:border-b-0">
                  {n.href ? (
                    <Link
                      href={n.href}
                      className="block px-2 py-4 transition-colors duration-200 ease-standard hover:bg-neutral-tint"
                    >
                      {body}
                    </Link>
                  ) : (
                    <div className="px-2 py-4">{body}</div>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}

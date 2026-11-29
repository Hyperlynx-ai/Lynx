"use client"

import { Bell } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState } from "react"

import { cn } from "@lynx/ui/lib/utils"

import { unreadNotifications } from "@/lib/applications/actions"

/**
 * The app bar's bell (roadmap 4.3): links to the notifications page and shows
 * how many are unread, checked again on every page change.
 */
export function NotificationBell({ href }: { href: string }) {
  const pathname = usePathname()
  const [unread, setUnread] = useState(0)

  useEffect(() => {
    let live = true
    // Opening the notifications page marks them read.
    if (pathname === href) {
      setUnread(0)
      return
    }
    unreadNotifications()
      .then((n) => {
        if (live) setUnread(n)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [pathname, href])

  const label = unread === 0 ? "Notifications" : `Notifications, ${unread} unread`

  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      aria-current={pathname === href ? "page" : undefined}
      className={cn(
        "inline-flex h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 px-1.5 text-text-secondary transition-colors duration-200 ease-standard hover:bg-neutral-tint hover:text-text-primary",
        pathname === href && "text-text-primary"
      )}
    >
      <Bell aria-hidden="true" className="size-4" />
      {unread > 0 ? (
        <span aria-hidden="true" className="flex items-center gap-1">
          <span className="size-1.5 rounded-pill bg-accent" />
          <span className="font-mono text-mono text-text-primary tabular">
            {unread > 99 ? "99+" : unread}
          </span>
        </span>
      ) : null}
    </Link>
  )
}

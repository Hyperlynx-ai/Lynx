"use client"

import { X } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"

import { Button } from "@lynx/ui/components/button"
import { cn } from "@lynx/ui/lib/utils"

/**
 * A detail view over a list (skill: Drawer): from the right on desktop, from
 * the bottom on phones, 350ms on the drawer curve. Closing goes to
 * `closeHref`; Escape and the backdrop close it too. Nothing depends on the
 * animation: under reduced motion it simply appears.
 */
export function Drawer({
  title,
  closeHref,
  children,
}: {
  title: string
  closeHref: string
  children: React.ReactNode
}) {
  const router = useRouter()
  const [shown, setShown] = useState(false)
  const closeButton = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  const close = () => {
    setShown(false)
    window.setTimeout(() => router.push(closeHref, { scroll: false }), 200)
  }

  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true))
    const opener = document.activeElement as HTMLElement | null
    closeButton.current?.focus()
    const overflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close()
      // Keep keyboard focus inside the drawer.
      if (event.key === "Tab" && panel.current) {
        const items = panel.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea, input, select, summary, [tabindex]:not([tabindex="-1"])'
        )
        const first = items[0]
        const last = items[items.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last?.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first?.focus()
        }
      }
    }
    document.addEventListener("keydown", onKey)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener("keydown", onKey)
      document.body.style.overflow = overflow
      opener?.focus?.()
    }
    // Runs once per opened drawer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="fixed inset-0 z-60">
      <div
        aria-hidden="true"
        onClick={close}
        className={cn(
          "absolute inset-0 bg-background/70 transition-opacity duration-300 ease-standard",
          shown ? "opacity-100" : "opacity-0"
        )}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
        className={cn(
          "absolute inset-x-0 bottom-0 flex max-h-[92svh] flex-col border-t border-border bg-surface shadow-popover transition-transform duration-350 ease-drawer",
          "md:inset-y-0 md:right-0 md:left-auto md:max-h-none md:w-full md:max-w-2xl md:border-t-0 md:border-l",
          shown
            ? "translate-x-0 translate-y-0"
            : "translate-y-full md:translate-x-full md:translate-y-0"
        )}
      >
        <div className="flex items-start justify-between gap-gap-sm border-b border-border px-6 py-4">
          <h2
            id="drawer-title"
            className="min-w-0 text-heading [overflow-wrap:anywhere] text-text-primary"
          >
            {title}
          </h2>
          <Button
            ref={closeButton}
            type="button"
            variant="ghostIcon"
            onClick={close}
            aria-label="Close"
            title="Close"
            className="shrink-0"
          >
            <X aria-hidden="true" className="size-4" />
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  )
}

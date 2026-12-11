"use client"

import { History, Maximize2, MessageSquare, SquarePen, X } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useRef, useState } from "react"

import { Button } from "@lynx/ui/components/button"
import { cn } from "@lynx/ui/lib/utils"

import { LynxChatList } from "./lynx-chat-list"
import { LynxConversation } from "./lynx-conversation"
import { useLynx } from "./use-lynx"

/**
 * Pages without the button: Lynx's own page, the interview room (no help
 * mid-interview) and the CV editor, which has its own Ask Lynx per section
 * and a save bar where the button would sit.
 */
const HIDDEN = [
  /^\/app\/lynx(\/|$)/,
  /^\/app\/interviews\/new(\/|$)/,
  /^\/app\/cv\/[^/]+\/edit(\/|$)/,
]

const PHONE = "(max-width: 767px)"

/**
 * "Ask Lynx" on every candidate page (7.1, ADR 0015): a floating button that
 * opens a side panel (full screen on phones) with the newest chat. The panel
 * doesn't block the page on larger screens, and a reply keeps streaming while
 * it is closed.
 */
export function LynxLauncher() {
  const pathname = usePathname()
  const lynx = useLynx()
  const { state, load, openChat } = lynx
  const [open, setOpen] = useState(false)
  const [list, setList] = useState(false)
  const loaded = useRef(false)
  // Set on pages without the button (Lynx's page can rename, delete or add
  // chats), so the panel reloads the next time it opens.
  const stale = useRef(false)
  const launcher = useRef<HTMLButtonElement>(null)
  const hidden = HIDDEN.some((pattern) => pattern.test(pathname))
  const busy = state.status === "thinking" || state.status === "writing"
  const title =
    state.chats?.find((chat) => chat.id === state.chatId)?.title ??
    (state.chatId ? "Chat" : "New chat")

  const show = () => {
    setOpen(true)
    if (!loaded.current || (stale.current && !busy)) {
      loaded.current = true
      stale.current = false
      void load(state.chatId ?? undefined)
    }
  }
  const close = () => {
    setOpen(false)
    setList(false)
    launcher.current?.focus()
  }

  useEffect(() => {
    if (hidden) stale.current = true
  }, [hidden])

  // On phones the panel covers the page: following a link in a reply closes it.
  useEffect(() => {
    if (window.matchMedia(PHONE).matches) setOpen(false)
  }, [pathname])

  // On phones the page under the full-screen panel doesn't scroll.
  useEffect(() => {
    if (!open || !window.matchMedia(PHONE).matches) return
    const overflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = overflow
    }
  }, [open])

  if (hidden) return null

  return (
    <>
      {/* Room at the end of the page, so the floating button never covers its last lines. */}
      <div aria-hidden="true" className="h-16" />
      <Button
        ref={launcher}
        type="button"
        variant="heroSecondary"
        aria-expanded={open}
        aria-controls="lynx-panel"
        onClick={() => (open ? close() : show())}
        className="fixed right-6 bottom-6 z-40 bg-surface px-5 shadow-popover hover:border-border-strong md:right-10 md:bottom-8"
      >
        <MessageSquare aria-hidden="true" className="size-4" />
        Ask Lynx
      </Button>
      <section
        id="lynx-panel"
        role="dialog"
        aria-modal="false"
        aria-labelledby="lynx-panel-title"
        inert={!open}
        onKeyDown={(event) => {
          if (event.key === "Escape") close()
        }}
        className={cn(
          "fixed inset-0 z-60 flex flex-col bg-surface",
          "md:inset-y-0 md:right-0 md:left-auto md:w-full md:max-w-md md:border-l md:border-border md:shadow-popover",
          // Visible at once on opening (so the message box can take focus);
          // hidden only once it has slid away on closing.
          open
            ? "visible translate-x-0 translate-y-0 [transition:transform_350ms_var(--ease-drawer)]"
            : "invisible translate-y-full [transition:transform_350ms_var(--ease-drawer),visibility_0s_linear_350ms] md:translate-x-full md:translate-y-0"
        )}
      >
        <div className="flex items-center gap-1 border-b border-border py-2 pr-3 pl-5">
          <h2
            id="lynx-panel-title"
            className="min-w-0 flex-1 truncate text-label text-text-primary"
            title={list ? undefined : title}
          >
            {list ? "Your chats" : title}
          </h2>
          <Button
            type="button"
            variant="ghostIcon"
            aria-label="Your chats"
            title="Your chats"
            aria-pressed={list}
            disabled={busy}
            onClick={() => setList((value) => !value)}
          >
            <History aria-hidden="true" className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghostIcon"
            aria-label="New chat"
            title="New chat"
            disabled={busy}
            onClick={() => {
              setList(false)
              void openChat(null)
            }}
          >
            <SquarePen aria-hidden="true" className="size-4" />
          </Button>
          <Button variant="ghostIcon" asChild>
            <Link
              href={state.chatId ? `/app/lynx?chat=${state.chatId}` : "/app/lynx"}
              aria-label="Open Lynx's page"
              title="Open Lynx's page"
              onClick={() => setOpen(false)}
            >
              <Maximize2 aria-hidden="true" className="size-4" />
            </Link>
          </Button>
          <Button
            type="button"
            variant="ghostIcon"
            aria-label="Close"
            title="Close"
            onClick={close}
          >
            <X aria-hidden="true" className="size-4" />
          </Button>
        </div>
        {list ? (
          <div className="flex min-h-0 flex-1 flex-col gap-gap-sm overflow-y-auto px-5 py-5">
            <LynxChatList
              chats={state.chats}
              activeId={state.chatId}
              onOpen={(id) => {
                setList(false)
                void openChat(id)
              }}
            />
            <p className="text-small text-text-secondary">
              Rename or delete chats on{" "}
              <Link
                href="/app/lynx"
                onClick={() => setOpen(false)}
                className="text-text-primary underline decoration-border-strong underline-offset-4"
              >
                Lynx&apos;s page
              </Link>
              .
            </p>
          </div>
        ) : (
          <LynxConversation lynx={lynx} variant="panel" autoFocus={open} />
        )}
      </section>
    </>
  )
}

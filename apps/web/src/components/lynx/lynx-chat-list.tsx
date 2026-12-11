"use client"

import type { LynxChat } from "@lynx/shared/lynx"
import { cn } from "@lynx/ui/lib/utils"

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" })

/** The person's chats as a ruled list; the open one is marked (skill: Lynx chat). */
export function LynxChatList({
  chats,
  activeId,
  disabled,
  onOpen,
}: {
  chats: LynxChat[] | null
  activeId: string | null
  disabled?: boolean
  onOpen: (id: string) => void
}) {
  if (chats === null) {
    return <p className="text-small text-text-secondary">Loading your chats…</p>
  }
  if (chats.length === 0) {
    return (
      <p className="text-small text-text-secondary">No chats yet. Your first message starts one.</p>
    )
  }
  return (
    <ul className="flex flex-col border-t border-border">
      {chats.map((chat) => {
        const active = chat.id === activeId
        return (
          <li key={chat.id} className="border-b border-border">
            <button
              type="button"
              disabled={disabled}
              aria-current={active ? "true" : undefined}
              onClick={() => onOpen(chat.id)}
              className={cn(
                "flex w-full cursor-pointer items-baseline justify-between gap-gap-sm px-3 py-3 text-left transition-colors duration-200 ease-standard disabled:cursor-not-allowed",
                active
                  ? "bg-accent-tint text-text-primary"
                  : "text-text-secondary hover:bg-neutral-tint hover:text-text-primary"
              )}
            >
              <span className="min-w-0 truncate text-label">{chat.title}</span>
              <time
                dateTime={chat.lastMessageAt}
                className="shrink-0 font-mono text-mono text-text-secondary tabular"
              >
                {day.format(new Date(chat.lastMessageAt))}
              </time>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

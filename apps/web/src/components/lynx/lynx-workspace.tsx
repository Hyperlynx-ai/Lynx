"use client"

import { SquarePen } from "lucide-react"
import { useEffect, useState } from "react"

import { LYNX_TITLE_MAX } from "@lynx/shared/lynx"
import { Button } from "@lynx/ui/components/button"
import { Input } from "@lynx/ui/components/input"
import { cn } from "@lynx/ui/lib/utils"

import { LYNX_AREAS, type LynxArea } from "@/lib/lynx/areas"

import { LynxChatList } from "./lynx-chat-list"
import { LynxConversation } from "./lynx-conversation"
import { useLynx } from "./use-lynx"

/** The open chat's title with Rename and Delete (a second click confirms). */
function ChatHeader({
  title,
  disabled,
  onRename,
  onDelete,
}: {
  title: string
  disabled: boolean
  onRename: (title: string) => Promise<boolean>
  onDelete: () => Promise<boolean>
}) {
  const [mode, setMode] = useState<"view" | "rename" | "delete">("view")
  const [draft, setDraft] = useState(title)
  const [failed, setFailed] = useState<string | null>(null)

  if (mode === "rename") {
    return (
      <form
        className="flex flex-col gap-2"
        onSubmit={async (event) => {
          event.preventDefault()
          if (!draft.trim()) return
          if (await onRename(draft.trim())) {
            setMode("view")
            setFailed(null)
          } else setFailed("Couldn't rename the chat. Try again.")
        }}
      >
        <label htmlFor="lynx-chat-title" className="text-label text-text-primary">
          Chat name
        </label>
        <div className="flex flex-wrap items-center gap-gap-sm">
          <Input
            id="lynx-chat-title"
            value={draft}
            maxLength={LYNX_TITLE_MAX}
            onChange={(event) => setDraft(event.target.value)}
            autoFocus
            className="max-w-md flex-1"
          />
          <Button type="submit" variant="heroSecondary" disabled={!draft.trim()}>
            Save name
          </Button>
          <Button type="button" variant="link" onClick={() => setMode("view")}>
            Cancel
          </Button>
        </div>
        {failed ? <p className="text-small text-error">{failed}</p> : null}
      </form>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-gap-md gap-y-2">
        <h2 className="min-w-0 text-heading [overflow-wrap:anywhere] text-text-primary">{title}</h2>
        {mode === "view" ? (
          <div className="flex shrink-0 gap-gap-md">
            <Button
              type="button"
              variant="link"
              disabled={disabled}
              onClick={() => {
                setDraft(title)
                setMode("rename")
              }}
            >
              Rename
            </Button>
            <Button
              type="button"
              variant="link"
              disabled={disabled}
              onClick={() => setMode("delete")}
            >
              Delete
            </Button>
          </div>
        ) : null}
      </div>
      {mode === "delete" ? (
        <div className="flex flex-wrap items-baseline gap-x-gap-md gap-y-2">
          <p className="text-body text-text-secondary">Its messages are deleted too.</p>
          <Button
            type="button"
            variant="link"
            onClick={async () => {
              if (!(await onDelete())) setFailed("Couldn't delete the chat. Try again.")
              setMode("view")
            }}
          >
            Delete “{title}”
          </Button>
          <Button type="button" variant="link" onClick={() => setMode("view")}>
            Keep
          </Button>
        </div>
      ) : null}
      {failed && mode === "view" ? <p className="text-small text-error">{failed}</p> : null}
    </div>
  )
}

/** Lynx's page: the chat list beside the open chat, for long conversations (7.1). */
export function LynxWorkspace({ area, initialChatId }: { area: LynxArea; initialChatId?: string }) {
  const { page } = LYNX_AREAS[area]
  const lynx = useLynx(area)
  const { state, load, openChat, rename, remove } = lynx
  const [listOpen, setListOpen] = useState(false)
  const busy = state.status === "thinking" || state.status === "writing"
  const chat = state.chats?.find((c) => c.id === state.chatId) ?? null

  useEffect(() => {
    void load(initialChatId === "new" ? null : initialChatId)
    // Loads once, with the chat from the link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The address names the open chat, so a reload or a shared tab reopens it.
  useEffect(() => {
    if (state.chats === null) return
    window.history.replaceState(null, "", state.chatId ? `${page}?chat=${state.chatId}` : page)
  }, [page, state.chatId, state.chats])

  const open = (id: string | null) => {
    setListOpen(false)
    void openChat(id)
  }

  return (
    <div className="grid gap-gap-md md:grid-cols-[16rem_minmax(0,1fr)] lg:grid-cols-[18rem_minmax(0,1fr)] lg:gap-gap-lg">
      <aside className="flex flex-col gap-gap-sm md:sticky md:top-24 md:self-start">
        <div className="flex flex-wrap items-center gap-gap-sm">
          <Button type="button" variant="heroSecondary" disabled={busy} onClick={() => open(null)}>
            <SquarePen aria-hidden="true" className="size-4" />
            New chat
          </Button>
          <Button
            type="button"
            variant="link"
            aria-expanded={listOpen}
            aria-controls="lynx-chats"
            onClick={() => setListOpen((value) => !value)}
            className="md:hidden"
          >
            {listOpen ? "Hide your chats" : `Your chats (${state.chats?.length ?? 0})`}
          </Button>
        </div>
        <div id="lynx-chats" className={cn(listOpen ? "block" : "hidden", "md:block")}>
          <LynxChatList chats={state.chats} activeId={state.chatId} disabled={busy} onOpen={open} />
        </div>
      </aside>
      <section aria-label="Chat" className="flex max-w-3xl min-w-0 flex-col gap-gap-md">
        {chat ? (
          <ChatHeader
            key={chat.id}
            title={chat.title}
            disabled={busy}
            onRename={(title) => rename(chat.id, title)}
            onDelete={() => remove(chat.id)}
          />
        ) : (
          <h2 className="text-heading text-text-primary">New chat</h2>
        )}
        <LynxConversation lynx={lynx} variant="page" />
      </section>
    </div>
  )
}

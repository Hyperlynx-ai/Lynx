"use client"

import { ArrowUp } from "lucide-react"
import { usePathname } from "next/navigation"
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"

import { LYNX_MESSAGE_MAX, type LynxMessage } from "@lynx/shared/lynx"
import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"
import { Textarea } from "@lynx/ui/components/textarea"
import { cn } from "@lynx/ui/lib/utils"

import { LynxCards } from "./lynx-cards"
import { LynxMarkdown } from "./lynx-markdown"
import type { Lynx } from "./use-lynx"

/** First questions offered in an empty chat. */
const SUGGESTIONS = [
  "Which countries suit my profile?",
  "How can I make my CV stronger?",
  "How does the Lynx Verified badge work?",
]

/** Six lines of body text plus the textarea's padding (skill: Lynx chat). */
const COMPOSER_MAX_PX = 6 * 24 + 22

function Message({ message, lynx }: { message: LynxMessage; lynx: Lynx }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] bg-neutral-tint px-4 py-2.5 text-body [overflow-wrap:anywhere] whitespace-pre-wrap text-text-primary">
          <span className="sr-only">You: </span>
          {message.content}
        </p>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-gap-sm">
      <div>
        <span className="sr-only">Lynx: </span>
        <LynxMarkdown>{message.content}</LynxMarkdown>
      </div>
      <LynxCards
        cards={message.cards}
        act={(index, action) => lynx.act(message.id, index, action)}
      />
    </div>
  )
}

/** Lynx's three dots, with what a tool is doing when one runs (7.2). */
function Thinking({ activity }: { activity: string | null }) {
  return (
    <p className="flex items-center gap-2 font-mono text-mono text-text-secondary">
      {activity ? <span>{activity}</span> : <span className="sr-only">Lynx is writing</span>}
      <span aria-hidden="true" className="inline-flex gap-1">
        <span className="animate-pulse">.</span>
        <span className="animate-pulse [animation-delay:150ms]">.</span>
        <span className="animate-pulse [animation-delay:300ms]">.</span>
      </span>
    </p>
  )
}

function Problem({ code, onNewChat }: { code: string; onNewChat: () => void }) {
  if (code === "daily_limit") {
    return (
      <Notice title="You've used today's messages">
        Lynx answers 20 messages in 24 hours. Each one frees up a day after you sent it.
      </Notice>
    )
  }
  if (code === "chat_full") {
    return (
      <Notice title="This chat is full">
        <span className="flex flex-col items-start gap-3">
          Start a new chat to keep going. Lynx still knows your profile there.
          <Button type="button" variant="heroSecondary" onClick={onNewChat}>
            Start a new chat
          </Button>
        </span>
      </Notice>
    )
  }
  if (code === "load_failed") {
    return (
      <Notice tone="error" title="Couldn't load your chats">
        Check your connection, then reload the page.
      </Notice>
    )
  }
  if (code === "signed_out") {
    return (
      <Notice tone="error" title="You're signed out">
        Log in again to keep chatting with Lynx.
      </Notice>
    )
  }
  return (
    <Notice tone="error" title="Lynx couldn't answer">
      Your message is back in the box. Try again in a moment.
    </Notice>
  )
}

function Composer({
  disabled,
  remaining,
  onSend,
  autoFocus,
}: {
  disabled: boolean
  remaining: number | null
  onSend: (text: string) => Promise<boolean>
  autoFocus?: boolean
}) {
  const id = useId()
  const [text, setText] = useState("")
  const box = useRef<HTMLTextAreaElement>(null)

  // Grows with the text up to six lines, then scrolls.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = "auto"
    // scrollHeight leaves out the border, which the box's height includes.
    const border = el.offsetHeight - el.clientHeight
    const height = el.scrollHeight + border
    el.style.height = `${Math.min(height, COMPOSER_MAX_PX)}px`
    el.style.overflowY = height > COMPOSER_MAX_PX ? "auto" : "hidden"
  }, [text])

  useEffect(() => {
    if (autoFocus) box.current?.focus()
  }, [autoFocus])

  const empty = !text.trim()
  const submit = async () => {
    const value = text.trim()
    if (!value || disabled) return
    setText("")
    const ok = await onSend(value)
    if (!ok) setText((now) => now || value)
    box.current?.focus()
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      className="flex flex-col gap-2"
    >
      <label htmlFor={id} className="sr-only">
        Message Lynx
      </label>
      <div className="flex items-end gap-2">
        <Textarea
          ref={box}
          id={id}
          rows={1}
          value={text}
          maxLength={LYNX_MESSAGE_MAX}
          placeholder="Ask Lynx"
          disabled={remaining === 0}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void submit()
            }
          }}
          className="min-h-11 resize-none"
        />
        <Button
          type="submit"
          variant="ghostIcon"
          disabled={disabled || empty || remaining === 0}
          aria-label="Send"
          title="Send"
          className="size-11"
        >
          <ArrowUp aria-hidden="true" className="size-4" />
        </Button>
      </div>
      <p className="flex flex-wrap justify-between gap-x-gap-sm text-small text-text-secondary">
        <span>Lynx can be wrong. Check visa rules and offers at the source.</span>
        {text.length > LYNX_MESSAGE_MAX - 200 ? (
          <span className="font-mono text-mono tabular">
            {text.length.toLocaleString("en")} / {LYNX_MESSAGE_MAX.toLocaleString("en")}
          </span>
        ) : remaining !== null && remaining <= 5 && remaining > 0 ? (
          <span>{remaining === 1 ? "1 message" : `${remaining} messages`} left today</span>
        ) : null}
      </p>
    </form>
  )
}

/**
 * One chat with Lynx: the messages, Lynx's reply streaming in, and the
 * composer (skill: Lynx chat). In the panel the messages scroll inside it; on
 * the page they scroll with the page and the composer stays at the bottom.
 */
export function LynxConversation({
  lynx,
  variant,
  autoFocus,
}: {
  lynx: Lynx
  variant: "panel" | "page"
  autoFocus?: boolean
}) {
  const { state, send, openChat } = lynx
  const pathname = usePathname()
  const log = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const busy = state.status === "thinking" || state.status === "writing"
  const remaining = state.limit ? Math.max(0, state.limit.max - state.limit.used) : null

  // Follows the reply while the reader is at the bottom; leaves them be if
  // they scrolled up to read.
  useEffect(() => {
    const scroller = variant === "panel" ? log.current : document.scrollingElement
    if (!scroller) return
    const target = variant === "panel" ? scroller : window
    const onScroll = () => {
      pinned.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80
    }
    target.addEventListener("scroll", onScroll, { passive: true })
    return () => target.removeEventListener("scroll", onScroll)
  }, [variant])

  useEffect(() => {
    // Nothing to follow in an empty chat: the page keeps its title in view.
    if (!pinned.current || (state.messages.length === 0 && !busy)) return
    const scroller = variant === "panel" ? log.current : document.scrollingElement
    scroller?.scrollTo({ top: scroller.scrollHeight })
  }, [state.messages, state.reply, state.cards, state.status, busy, variant])

  const empty = state.messages.length === 0 && state.status !== "loading"

  return (
    <div className={cn("flex flex-col", variant === "panel" ? "min-h-0 flex-1" : "gap-gap-md")}>
      <div
        ref={log}
        role="log"
        aria-label="Messages"
        aria-busy={busy || state.status === "loading"}
        className={cn(
          "flex flex-col gap-gap-md",
          variant === "panel" ? "min-h-0 flex-1 overflow-y-auto px-5 py-5" : "min-h-[40svh]"
        )}
      >
        {state.status === "loading" ? (
          <p className="text-small text-text-secondary">Opening the chat…</p>
        ) : null}
        {empty ? (
          <div className="flex flex-col gap-gap-sm">
            <p className="text-body text-text-secondary">
              Ask about moving abroad, your CV or how Hyperlynx works. Lynx knows your profile and
              what you&apos;ve told it.
            </p>
            <ul className="flex flex-col items-start gap-2">
              {SUGGESTIONS.map((question) => (
                <li key={question}>
                  <button
                    type="button"
                    disabled={busy || remaining === 0}
                    onClick={() => void send(question, pathname)}
                    className="cursor-pointer border border-border px-3 py-2 text-left text-small text-text-primary transition-colors duration-200 ease-standard hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {question}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {state.messages.map((message) => (
          <Message key={message.id} message={message} lynx={lynx} />
        ))}
        {busy && state.reply ? (
          <div>
            <span className="sr-only">Lynx: </span>
            <LynxMarkdown>{state.reply}</LynxMarkdown>
          </div>
        ) : null}
        {busy ? <LynxCards cards={state.cards} /> : null}
        {state.status === "thinking" ? <Thinking activity={state.activity} /> : null}
        {state.error ? <Problem code={state.error} onNewChat={() => void openChat(null)} /> : null}
        {remaining === 0 && state.error !== "daily_limit" ? (
          <Problem code="daily_limit" onNewChat={() => void openChat(null)} />
        ) : null}
      </div>
      <div
        className={cn(
          "border-t border-border bg-surface",
          variant === "panel" ? "px-5 pt-3 pb-4" : "sticky bottom-0 bg-background pt-3 pb-4"
        )}
      >
        <Composer
          disabled={busy || state.status === "loading"}
          remaining={remaining}
          onSend={(text) => send(text, pathname)}
          autoFocus={autoFocus}
        />
      </div>
    </div>
  )
}

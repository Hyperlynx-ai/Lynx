import type { Metadata } from "next"

import { Headline } from "@lynx/ui/components/headline"

import { LynxWorkspace } from "@/components/lynx/lynx-workspace"

export const metadata: Metadata = { title: "Lynx" }

const ID = /^[0-9a-f-]{36}$/i

/** Lynx's chats on a page of their own, for long conversations (7.1). */
export default async function LynxPage({
  searchParams,
}: {
  searchParams: Promise<{ chat?: string | string[] }>
}) {
  const { chat } = await searchParams
  const chatId = typeof chat === "string" && (chat === "new" || ID.test(chat)) ? chat : undefined
  return (
    <div className="flex flex-col gap-gap-lg">
      <Headline
        as="h1"
        size="title"
        title="Lynx"
        lede="Your AI career agent. Ask about moving abroad, your CV or how Hyperlynx works; Lynx answers from your profile and what it knows about you."
      />
      <LynxWorkspace area="candidate" initialChatId={chatId} />
    </div>
  )
}

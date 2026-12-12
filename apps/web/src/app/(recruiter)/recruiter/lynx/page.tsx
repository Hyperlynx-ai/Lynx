import type { Metadata } from "next"

import { Headline } from "@lynx/ui/components/headline"

import { LynxWorkspace } from "@/components/lynx/lynx-workspace"
import { requireCompany } from "@/lib/recruiter/api"

export const metadata: Metadata = { title: "Lynx" }

const ID = /^[0-9a-f-]{36}$/i

/** The recruiter's chats with Lynx on a page of their own (7.4). */
export default async function RecruiterLynxPage({
  searchParams,
}: {
  searchParams: Promise<{ chat?: string | string[] }>
}) {
  await requireCompany()
  const { chat } = await searchParams
  const chatId = typeof chat === "string" && (chat === "new" || ID.test(chat)) ? chat : undefined
  return (
    <div className="flex flex-col gap-gap-lg">
      <Headline
        as="h1"
        size="title"
        title="Lynx"
        lede="Your AI hiring agent. Ask about your jobs and applicants, search for candidates, or have a job description written."
      />
      <LynxWorkspace area="recruiter" initialChatId={chatId} />
    </div>
  )
}

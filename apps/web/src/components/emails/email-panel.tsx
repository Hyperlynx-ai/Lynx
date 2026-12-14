import { Notice } from "@lynx/ui/components/notice"
import { Panel } from "@lynx/ui/components/panel"

import { getEmailChoices } from "@/lib/emails/api"

import { EmailChoices } from "./email-choices"

/** "Your emails": which ones the signed-in person gets (chunk 8.1). */
export async function EmailPanel() {
  const choices = await getEmailChoices()
  if (choices?.length === 0) return null
  return (
    <Panel className="flex flex-col gap-gap-md">
      <div>
        <h2 className="text-label text-text-primary">Your emails</h2>
        <p className="mt-1 text-body text-text-secondary">
          Which emails you get. Changes are saved at once. Emails your account needs, like a
          password reset, are always sent.
        </p>
      </div>
      {choices ? (
        <EmailChoices choices={choices} />
      ) : (
        <Notice tone="error">Your email choices didn&apos;t load. Reload the page.</Notice>
      )}
    </Panel>
  )
}

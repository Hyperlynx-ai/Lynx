import type { Metadata } from "next"

import { AccountSettings } from "@/components/account-settings"
import { EmailPanel } from "@/components/emails/email-panel"
import { getSessionUser } from "@/lib/auth/session"

export const metadata: Metadata = { title: "Settings" }

export default async function RecruiterSettings() {
  const user = await getSessionUser()
  return (
    <AccountSettings email={user?.email ?? ""}>
      <EmailPanel />
    </AccountSettings>
  )
}

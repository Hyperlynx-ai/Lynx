import type { Metadata } from "next"

import { NotificationList } from "@/components/notifications/notification-list"
import { getNotifications } from "@/lib/applications/api"

export const metadata: Metadata = { title: "Notifications" }

export default async function RecruiterNotificationsPage() {
  const { data, status } = await getNotifications()
  return (
    <NotificationList
      data={data}
      status={status}
      lede="New applicants, your company's review and colleagues who join."
      empty="New applicants and updates about your company will show here."
    />
  )
}

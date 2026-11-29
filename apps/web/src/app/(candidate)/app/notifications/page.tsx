import type { Metadata } from "next"

import { NotificationList } from "@/components/notifications/notification-list"
import { getNotifications } from "@/lib/applications/api"

export const metadata: Metadata = { title: "Notifications" }

export default async function CandidateNotificationsPage() {
  const { data, status } = await getNotifications()
  return (
    <NotificationList
      data={data}
      status={status}
      lede="Updates on your applications, newest first."
      empty="Updates on your applications will show here."
    />
  )
}

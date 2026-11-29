"use client"

import { useEffect } from "react"

import { markNotificationsRead } from "@/lib/applications/actions"

/** Marks every notification read once the page is open (the dots stay for this visit). */
export function MarkRead() {
  useEffect(() => {
    void markNotificationsRead()
  }, [])
  return null
}

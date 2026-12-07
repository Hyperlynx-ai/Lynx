import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { InterviewTrack } from "@lynx/shared/interviews"

import { InterviewFlow } from "@/components/interviews/interview-flow"

export const metadata: Metadata = { title: "Set up your interview" }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

/**
 * Setting up and running an interview (roadmap 5.2): consent, camera and
 * microphone check, the room, and the end screen. The kind and track come
 * from the form on /app/interviews.
 */
export default async function NewInterviewPage({ searchParams }: Props) {
  const params = await searchParams
  const kind =
    params.kind === "verification" ? "verification" : params.kind === "practice" ? "practice" : null
  const track = InterviewTrack.safeParse(params.track)
  if (!kind || !track.success) redirect("/app/interviews")
  return <InterviewFlow kind={kind} track={track.data} />
}

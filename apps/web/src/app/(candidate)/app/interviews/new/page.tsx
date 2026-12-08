import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { CHOOSABLE_TRACKS, InterviewTrack } from "@lynx/shared/interviews"

import { InterviewFlow } from "@/components/interviews/interview-flow"
import { getApplyContext } from "@/lib/applications/api"
import { isOpenStatus } from "@/lib/interviews/copy"
import { getOpportunity } from "@/lib/opportunities/api"

export const metadata: Metadata = { title: "Set up your interview" }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const UUID = /^[0-9a-f-]{36}$/i

/**
 * Setting up and running an interview (roadmap 5.2): consent, camera and
 * microphone check, the room, and the end screen. The kind and track come
 * from the form on /app/interviews; a job interview (5.7) comes from a job's
 * page with the job, either the one the job asks for (kind "job") or
 * practice for it.
 */
export default async function NewInterviewPage({ searchParams }: Props) {
  const params = await searchParams
  const kind =
    params.kind === "verification" || params.kind === "practice" || params.kind === "job"
      ? params.kind
      : null
  const track = InterviewTrack.safeParse(params.track)
  if (!kind || !track.success) redirect("/app/interviews")

  if (track.data !== "job") {
    if (kind === "job" || !(CHOOSABLE_TRACKS as readonly string[]).includes(track.data)) {
      redirect("/app/interviews")
    }
    return <InterviewFlow kind={kind} track={track.data} />
  }

  // The job track: the job from the feed, and for its own interview, where
  // the application stands.
  const jobId = typeof params.job === "string" && UUID.test(params.job) ? params.job : null
  if (!jobId || kind === "verification") redirect("/app/interviews")
  const { data } = await getOpportunity(jobId)
  if (!data) redirect(`/app/opportunities/${jobId}`)
  if (kind === "job") {
    const apply = (await getApplyContext(jobId)).data
    const done = apply?.jobInterview
    if (
      !apply?.job.requireInterview ||
      !apply.job.open ||
      apply.existing ||
      done?.taken ||
      (done && isOpenStatus(done.status))
    ) {
      redirect(`/app/opportunities/${jobId}/apply`)
    }
  }
  const job = {
    jobId,
    title: data.job.title,
    company: data.affiliated?.company.name ?? data.job.company ?? null,
  }
  return <InterviewFlow kind={kind} track="job" job={job} />
}

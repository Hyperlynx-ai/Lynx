"use client"

import dynamic from "next/dynamic"
import { useState } from "react"

import {
  type InterviewKind,
  type InterviewTrack,
  isProctored,
  isRecorded,
} from "@lynx/shared/interviews"

import type { InterviewJob } from "@/lib/interviews/copy"
import type { Recording } from "@/lib/interviews/recorder"

import { ConsentStep, type ConsentChoices } from "./consent-step"
import { DeviceCheck, type ChosenDevices } from "./device-check"
import { EndStep, type EndReason } from "./end-step"

// The room pulls in LiveKit's client; load it only when an interview starts.
const InterviewRoom = dynamic(() => import("./interview-room").then((m) => m.InterviewRoom), {
  ssr: false,
})

type Step =
  | { name: "consent" }
  | { name: "devices"; choices: ConsentChoices }
  | {
      name: "room"
      interviewId: string
      serverUrl: string
      token: string
      devices: ChosenDevices
    }
  | { name: "ended"; interviewId: string; reason: EndReason; recording: Recording | null }

/**
 * The interview, one step at a time on one page: the join token lives only
 * in memory, and the camera permission from the check carries into the room.
 */
export function InterviewFlow({
  kind,
  track,
  job,
}: {
  kind: InterviewKind
  track: InterviewTrack
  /** The job track (5.7): the job it is for. */
  job?: InterviewJob & { jobId: string }
}) {
  const [step, setStep] = useState<Step>({ name: "consent" })

  switch (step.name) {
    case "consent":
      return (
        <ConsentStep
          kind={kind}
          track={track}
          job={job}
          onContinue={(choices) => setStep({ name: "devices", choices })}
        />
      )
    case "devices":
      return (
        <DeviceCheck
          kind={kind}
          track={track}
          job={job}
          choices={step.choices}
          onBack={() => setStep({ name: "consent" })}
          onStarted={(started, devices) => setStep({ name: "room", ...started, devices })}
        />
      )
    case "room":
      return (
        <InterviewRoom
          interviewId={step.interviewId}
          serverUrl={step.serverUrl}
          token={step.token}
          devices={step.devices}
          record={isRecorded(kind)}
          proctor={isProctored(kind)}
          onEnded={(reason, recording) =>
            setStep({ name: "ended", interviewId: step.interviewId, reason, recording })
          }
        />
      )
    case "ended":
      return (
        <EndStep
          interviewId={step.interviewId}
          reason={step.reason}
          recorded={isRecorded(kind)}
          recording={step.recording}
        />
      )
  }
}

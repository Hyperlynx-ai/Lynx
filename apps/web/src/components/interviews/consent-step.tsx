"use client"

import Link from "next/link"
import { useState } from "react"

import {
  INTERVIEW_MINUTES,
  INTERVIEW_QUESTIONS,
  INTERVIEW_TRACKS,
  type InterviewKind,
  type InterviewTrack,
  isProctored,
  isRecorded,
  RECORDING_KEEP_DAYS,
  SNAPSHOT_KEEP_DAYS,
} from "@lynx/shared/interviews"
import { Button } from "@lynx/ui/components/button"
import { Checkbox } from "@lynx/ui/components/checkbox"
import { Headline } from "@lynx/ui/components/headline"
import { Panel } from "@lynx/ui/components/panel"

import type { InterviewJob } from "@/lib/interviews/copy"

export type ConsentChoices = { shareResults: boolean; shareRecording: boolean }

type Props = {
  kind: InterviewKind
  track: InterviewTrack
  /** The job track (5.7): the job it is for. */
  job?: InterviewJob & { jobId: string }
  onContinue: (choices: ConsentChoices) => void
}

/**
 * What happens in the interview and the candidate's consent (policy PRIV-03).
 * Only what happens today is described: verification and job interviews are
 * recorded (5.5) and proctored (5.6), both part of the consent; a job
 * interview's scores go with the application (5.7). The wording's version is
 * INTERVIEW_CONSENT_VERSION in apps/api.
 */
export function ConsentStep({ kind, track, job, onContinue }: Props) {
  const [agreed, setAgreed] = useState(false)
  const [shareResults, setShareResults] = useState(true)
  const [shareRecording, setShareRecording] = useState(false)
  const verification = kind === "verification"
  const forTheJob = kind === "job"
  const recorded = isRecorded(kind)
  const proctored = isProctored(kind)
  const company = job?.company ?? "The company"
  const role = job ? `${job.title}${job.company ? ` at ${job.company}` : ""}` : ""

  const facts = [
    `Lynx, our AI interviewer, talks with you by voice for about ${INTERVIEW_MINUTES} minutes and asks ${INTERVIEW_QUESTIONS} main questions, with follow-ups. Answer as you would in a real interview.`,
    "Lynx hears your microphone and sees your camera. Both are sent to Google's Gemini model, which runs the interview.",
    job
      ? "Lynx picks the questions from this job's description and your profile and CV. An AI model reads them to plan the interview, without your name or contact details."
      : "Lynx picks the questions from your profile and CV. An AI model reads them to plan the interview, without your name or contact details.",
    recorded
      ? `We keep a written transcript of what you and Lynx said, and your browser records this interview (your camera and both voices). We keep the recording for ${RECORDING_KEEP_DAYS} days; you and the Hyperlynx team can watch it.`
      : "We keep a written transcript of what you and Lynx said. Practice interviews aren't recorded.",
    ...(proctored
      ? [
          `It runs in full screen and is proctored: your browser checks that you're alone and facing the screen, that no phone is in view, and that you stay on this page. It notes moments that look unusual, with a small picture of the camera kept ${SNAPSHOT_KEEP_DAYS} days. A person at Hyperlynx reviews anything serious ${forTheJob ? "before it counts" : "before it affects your badge"}; a flag never fails you on its own.`,
        ]
      : []),
    verification
      ? "You decide below whether recruiters on Hyperlynx can see the results."
      : forTheJob
        ? `When you apply, ${company} sees your overall score, your five skill scores and the integrity summary. Never the transcript, the recording or Lynx's coaching.`
        : "Practice interviews are private: recruiters never see them.",
    forTheJob
      ? "You get one try for this job: once it starts, it counts, even if you end it early. If it breaks on our side, you can take it again."
      : "You can end the interview at any time. An interview you start counts toward your limit.",
  ]

  return (
    <div className="flex max-w-4xl flex-col gap-gap-md">
      <Headline
        as="h1"
        size="title"
        title="Before you start"
        lede={
          job
            ? `${forTheJob ? "The Lynx interview" : "A practice interview"} for ${role}. Here is what happens and what we keep.`
            : `A ${INTERVIEW_TRACKS[track].toLowerCase()} ${kind} interview with Lynx. Here is what happens and what we keep.`
        }
        className="[overflow-wrap:anywhere]"
      />
      <Panel className="flex flex-col gap-gap-md">
        <ul className="flex flex-col border-t border-border">
          {facts.map((fact) => (
            <li
              key={fact}
              className="border-b border-border-subtle py-3 text-body text-text-secondary"
            >
              {fact}
            </li>
          ))}
        </ul>
        {verification ? (
          <div className="flex flex-col gap-gap-sm">
            <Checkbox
              checked={shareResults}
              onChange={(e) => setShareResults(e.target.checked)}
              label="Share my results with recruiters"
              description="Recruiters you apply to see your score and the Lynx Verified badge. Leave it off to keep the results to yourself."
            />
            <Checkbox
              checked={shareResults && shareRecording}
              disabled={!shareResults}
              onChange={(e) => setShareRecording(e.target.checked)}
              label="Also share the recording"
              description="Recruiters you apply to can watch it. You can change both choices later on the interview's page."
            />
          </div>
        ) : null}
        <Checkbox
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          label={
            proctored
              ? "I agree that Lynx hears and sees me, and that this interview is recorded and proctored"
              : recorded
                ? "I agree that Lynx hears and sees me, and that this interview is recorded"
                : "I agree that Lynx hears and sees me during this interview"
          }
          description="Needed to start the interview."
        />
        <div className="flex flex-wrap items-center gap-gap-md">
          <Button
            type="button"
            variant="heroPrimary"
            disabled={!agreed}
            onClick={() =>
              onContinue({
                shareResults: verification && shareResults,
                shareRecording: verification && shareResults && shareRecording,
              })
            }
          >
            Check camera and microphone
          </Button>
          <Button asChild variant="link">
            <Link href={job ? `/app/opportunities/${job.jobId}` : "/app/interviews"}>Cancel</Link>
          </Button>
        </div>
      </Panel>
    </div>
  )
}

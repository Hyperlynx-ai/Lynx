"use client"

import Link from "next/link"
import { useState } from "react"

import {
  INTERVIEW_MINUTES,
  INTERVIEW_QUESTIONS,
  INTERVIEW_TRACKS,
  type InterviewTrack,
} from "@lynx/shared/interviews"
import { Button } from "@lynx/ui/components/button"
import { Checkbox } from "@lynx/ui/components/checkbox"
import { Headline } from "@lynx/ui/components/headline"
import { Panel } from "@lynx/ui/components/panel"

export type ConsentChoices = { shareResults: boolean }

type Props = {
  kind: "practice" | "verification"
  track: InterviewTrack
  onContinue: (choices: ConsentChoices) => void
}

/**
 * What happens in the interview and the candidate's consent (policy PRIV-03).
 * Only what happens today is described: recording (5.5) and proctoring (5.6)
 * add their own lines and consents when they arrive. The wording's version is
 * INTERVIEW_CONSENT_VERSION in apps/api.
 */
export function ConsentStep({ kind, track, onContinue }: Props) {
  const [agreed, setAgreed] = useState(false)
  const [shareResults, setShareResults] = useState(true)
  const verification = kind === "verification"

  const facts = [
    `Lynx, our AI interviewer, talks with you by voice for about ${INTERVIEW_MINUTES} minutes and asks ${INTERVIEW_QUESTIONS} main questions, with follow-ups. Answer as you would in a real interview.`,
    "Lynx hears your microphone and sees your camera. Both are sent to Google's Gemini model, which runs the interview.",
    "Lynx picks the questions from your profile and CV. An AI model reads them to plan the interview, without your name or contact details.",
    "We keep a written transcript of what you and Lynx said. Audio and video aren't saved.",
    verification
      ? "You decide below whether recruiters on Hyperlynx can see the results."
      : "Practice interviews are private: recruiters never see them.",
    "You can end the interview at any time. An interview you start counts toward your limit.",
  ]

  return (
    <div className="flex max-w-4xl flex-col gap-gap-md">
      <Headline
        as="h1"
        size="title"
        title="Before you start"
        lede={`A ${INTERVIEW_TRACKS[track].toLowerCase()} ${kind} interview with Lynx. Here is what happens and what we keep.`}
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
          <Checkbox
            checked={shareResults}
            onChange={(e) => setShareResults(e.target.checked)}
            label="Share my results with recruiters"
            description="Recruiters can see how the interview went when they look at your profile. Leave it off to keep the results to yourself."
          />
        ) : null}
        <Checkbox
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          label="I agree that Lynx hears and sees me during this interview"
          description="Needed to start the interview."
        />
        <div className="flex flex-wrap items-center gap-gap-md">
          <Button
            type="button"
            variant="heroPrimary"
            disabled={!agreed}
            onClick={() => onContinue({ shareResults: verification && shareResults })}
          >
            Check camera and microphone
          </Button>
          <Button asChild variant="link">
            <Link href="/app/interviews">Cancel</Link>
          </Button>
        </div>
      </Panel>
    </div>
  )
}

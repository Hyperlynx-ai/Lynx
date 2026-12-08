import {
  INTERVIEW_MINUTES,
  INTERVIEW_STATUSES,
  INTERVIEW_TRACKS,
  type InterviewKind,
  type InterviewStatus,
  type InterviewTrack,
  PRACTICE_PER_DAY,
  VERIFICATION_EVERY_DAYS,
} from "@lynx/shared/interviews"

/** What each track covers, in the candidate's words (matches services/interview-agent/prompts/tracks). */
export const TRACK_DESCRIPTIONS = {
  behavioral:
    "Real situations from your studies, internships and jobs: teamwork, mistakes, deadlines.",
  technical: "The skills of your field: how you approach a problem and the projects you built.",
  global_fit: "Working abroad: the countries you target, adapting to a new workplace, your plans.",
  career_coach: "A coaching conversation about your goals, with a suggestion after each answer.",
} as const

export const KIND_DESCRIPTIONS = {
  practice: `Private, just for you. Up to ${PRACTICE_PER_DAY} a day.`,
  verification: `Recruiters can see your results if you choose. Once every ${VERIFICATION_EVERY_DAYS} days.`,
} as const

/** Badge tone per status: done is mint, broken is red, the rest neutral. */
export const STATUS_TONES: Record<InterviewStatus, "accent" | "neutral" | "error"> = {
  created: "neutral",
  live: "neutral",
  completed: "accent",
  no_show: "neutral",
  failed: "error",
  abandoned: "neutral",
}

export const statusLabel = (status: InterviewStatus) => INTERVIEW_STATUSES[status]

/** The job a job-track interview is for (5.7). */
export type InterviewJob = { jobId: string | null; title: string; company: string | null }

/** "Technical practice interview", or "Interview for Data Analyst" on the job track (5.7). */
export function interviewTitle(i: {
  kind: InterviewKind
  track: InterviewTrack
  job?: InterviewJob | null
}): string {
  if (i.track === "job") {
    const what = i.kind === "practice" ? "Practice interview" : "Interview"
    return i.job ? `${what} for ${i.job.title}` : `${what} for a job`
  }
  const kind = i.kind === "verification" ? "verification" : "practice"
  return `${INTERVIEW_TRACKS[i.track]} ${kind} interview`
}

/** How the Hyperlynx team's review queue names an interview (5.6, 5.7). */
export function reviewLabel(i: {
  kind: InterviewKind
  track: InterviewTrack
  jobTitle: string | null
  jobCompany: string | null
}): string {
  if (i.kind !== "job") return `${INTERVIEW_TRACKS[i.track]} verification`
  if (!i.jobTitle) return "Job interview"
  return `Job interview: ${i.jobTitle}${i.jobCompany ? ` at ${i.jobCompany}` : ""}`
}

/** Where a job interview (5.7) is set up: the job's own, or practice for it. */
export const jobInterviewHref = (jobId: string, kind: "job" | "practice") =>
  `/app/interviews/new?kind=${kind}&track=job&job=${encodeURIComponent(jobId)}`

/** Job interview statuses that are still open (the room may still be running). */
export const isOpenStatus = (status: InterviewStatus) => status === "created" || status === "live"

/** Why an interview couldn't start, and what to do (API error codes from apps/api). */
export function startError(code: string): string {
  switch (code) {
    case "practice_limit":
      return `You've had ${PRACTICE_PER_DAY} practice interviews in the last 24 hours. You can start another one tomorrow.`
    case "verification_wait":
      return `You can take a verification interview once every ${VERIFICATION_EVERY_DAYS} days. Try a practice interview in the meantime.`
    case "interview_in_progress":
      return "You already have an interview open, maybe in another tab. It closes within a few minutes; then start again."
    case "interviews_not_configured":
      return "Interviews aren't switched on yet. Try again later."
    case "livekit_unavailable":
      return "We couldn't reach the interview service. Try again in a minute."
    case "not_a_candidate":
      return "Interviews are for candidate accounts."
    case "job_interview_taken":
      return "You've already taken the Lynx interview for this job. You get one try; it goes with your application."
    case "already_applied":
      return "You've already applied for this job, so its interview is done."
    case "job_not_found":
      return "This job is no longer on Hyperlynx."
    case "not_available":
      return "This job isn't asking for a Lynx interview any more. Open the job to see how to apply."
    default:
      return "The interview didn't start. Try again in a moment."
  }
}

/** "12:00" style time for durations and the room's clock. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`
}

export const PLANNED_SECONDS = INTERVIEW_MINUTES * 60

/**
 * Which main question Lynx is on, from the attributes the agent sets on its
 * participant (services/interview-agent, 5.3). Null before the first one.
 */
export function questionOf(
  attributes: Readonly<Record<string, string>> | undefined
): { n: number; total: number } | null {
  const n = Number(attributes?.["lynx.question"])
  const total = Number(attributes?.["lynx.questions"])
  if (!Number.isInteger(n) || !Number.isInteger(total) || n < 1 || total < n) return null
  return { n, total }
}

/** "6 Dec 2026" (UTC, like the other dates in the app). */
export function day(value: Date | string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(typeof value === "string" ? new Date(value) : value)
}

/** "in about 4 hours" / "in 25 minutes": time zone free, for the next free slot. */
export function fromNow(date: Date, now: number): string {
  const minutes = Math.max(1, Math.ceil((date.getTime() - now) / 60_000))
  if (minutes < 60) return `in ${minutes} ${minutes === 1 ? "minute" : "minutes"}`
  const hours = Math.round(minutes / 60)
  return `in about ${hours} ${hours === 1 ? "hour" : "hours"}`
}

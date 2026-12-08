"use server"

import { revalidatePath } from "next/cache"

import {
  InterviewSharingInput,
  type InterviewStatus,
  ProctoringReport,
  ProctoringStartInput,
  RecordingUploadInput,
  StartInterviewInput,
} from "@lynx/shared/interviews"

import { apiFetchAsUser } from "@/lib/api/server"

export type StartResult =
  { ok: true; interviewId: string; serverUrl: string; token: string } | { ok: false; error: string }

/**
 * Starts an interview (apps/api creates it, sends Lynx to the room and
 * returns a join token). The token is for this candidate's browser only: it
 * lets them join this one room with camera and microphone for 30 minutes.
 */
export async function startInterview(input: StartInterviewInput): Promise<StartResult> {
  const parsed = StartInterviewInput.safeParse(input)
  if (!parsed.success) return { ok: false, error: "invalid_input" }
  const res = await apiFetchAsUser("/me/interviews", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(parsed.data),
  })
  const data = (await res.json().catch(() => null)) as {
    interview?: { id: string }
    connection?: { serverUrl: string; token: string }
    error?: string
  } | null
  if (res.status === 201 && data?.interview && data.connection) {
    return {
      ok: true,
      interviewId: data.interview.id,
      serverUrl: data.connection.serverUrl,
      token: data.connection.token,
    }
  }
  return { ok: false, error: data?.error ?? `http_${res.status}` }
}

/** Where an interview stands, for the end screen (null if it can't be read). */
export async function interviewStatus(
  id: string
): Promise<{ status: InterviewStatus; durationS: number | null } | null> {
  const res = await apiFetchAsUser(`/me/interviews/${encodeURIComponent(id)}`)
  if (!res.ok) return null
  const data = (await res.json()) as {
    interview: { status: InterviewStatus; durationS: number | null }
  }
  return { status: data.interview.status, durationS: data.interview.durationS }
}

export type ScoreResult = { ok: true } | { ok: false; error: string }

/**
 * Asks Lynx to score an ended interview (5.4). Takes about a minute; the API
 * makes sure it runs once, so calling it again while it runs is harmless.
 */
export async function scoreInterview(id: string): Promise<ScoreResult> {
  const res = await apiFetchAsUser(`/me/interviews/${encodeURIComponent(id)}/score`, {
    method: "POST",
  })
  if (res.ok) return { ok: true }
  const body = (await res.json().catch(() => null)) as { error?: string } | null
  return { ok: false, error: body?.error ?? `http_${res.status}` }
}

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string }

async function errorOf(res: Response) {
  const body = (await res.json().catch(() => null)) as { error?: string } | null
  return body?.error ?? `http_${res.status}`
}

/**
 * A signed link to upload a verification interview's recording to (5.5).
 * The browser then uploads the file straight to Storage (not through here:
 * server actions and Vercel functions take a few MB at most).
 */
export async function startRecordingUpload(
  id: string,
  upload: RecordingUploadInput
): Promise<ActionResult<{ uploadUrl: string }>> {
  const parsed = RecordingUploadInput.safeParse(upload)
  if (!parsed.success) return { ok: false, error: "too_large" }
  const res = await apiFetchAsUser(`/me/interviews/${encodeURIComponent(id)}/recording`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(parsed.data),
  })
  if (!res.ok) return { ok: false, error: await errorOf(res) }
  return { ok: true, data: (await res.json()) as { uploadUrl: string } }
}

/** Tells the API the upload finished, so it checks and keeps the recording (5.5). */
export async function recordingSaved(id: string): Promise<ActionResult> {
  const res = await apiFetchAsUser(`/me/interviews/${encodeURIComponent(id)}/recording/saved`, {
    method: "POST",
  })
  return res.ok ? { ok: true, data: undefined } : { ok: false, error: await errorOf(res) }
}

/** Changes what recruiters see of a verification interview (5.5). */
export async function updateSharing(
  id: string,
  sharing: InterviewSharingInput
): Promise<ActionResult<{ shareResults: boolean; shareRecording: boolean }>> {
  const parsed = InterviewSharingInput.safeParse(sharing)
  if (!parsed.success) return { ok: false, error: "invalid_input" }
  const res = await apiFetchAsUser(`/me/interviews/${encodeURIComponent(id)}/sharing`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(parsed.data),
  })
  if (!res.ok) return { ok: false, error: await errorOf(res) }
  const data = (await res.json()) as {
    interview: { shareResults: boolean; shareRecording: boolean }
  }
  revalidatePath(`/app/interviews/${id}`)
  return {
    ok: true,
    data: {
      shareResults: data.interview.shareResults,
      shareRecording: data.interview.shareRecording,
    },
  }
}

/** The browser started proctoring a verification interview (5.6), with the checks it can run. */
export async function startProctoring(
  id: string,
  input: ProctoringStartInput
): Promise<ActionResult> {
  const parsed = ProctoringStartInput.safeParse(input)
  if (!parsed.success) return { ok: false, error: "invalid_input" }
  const res = await apiFetchAsUser(`/me/interviews/${encodeURIComponent(id)}/proctoring/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(parsed.data),
  })
  return res.ok ? { ok: true, data: undefined } : { ok: false, error: await errorOf(res) }
}

/** Flagged moments from the room, a few at a time, with their snapshots (5.6). */
export async function reportProctoring(
  id: string,
  report: ProctoringReport
): Promise<ActionResult> {
  const parsed = ProctoringReport.safeParse(report)
  if (!parsed.success) return { ok: false, error: "invalid_input" }
  const res = await apiFetchAsUser(`/me/interviews/${encodeURIComponent(id)}/proctoring/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(parsed.data),
  })
  return res.ok ? { ok: true, data: undefined } : { ok: false, error: await errorOf(res) }
}

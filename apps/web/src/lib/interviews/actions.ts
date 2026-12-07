"use server"

import { type InterviewStatus, StartInterviewInput } from "@lynx/shared/interviews"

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

import type { IntakeChanges } from "@lynx/shared/intake"

import type { Intake } from "@/lib/intake/api"

export type IntakeResult = { ok: true; intake: Intake } | { ok: false; error: string }

/** A browser finishes a request of this size when its page is closed. */
const KEEP_ALIVE_BYTES = 60_000

/** Requests of the open form (app/program/form/[part]/route.ts). */
async function post(programme: string, part: string, body: unknown): Promise<IntakeResult> {
  const text = JSON.stringify(body)
  try {
    const res = await fetch(`/app/program/form/${part}?programme=${programme}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: text,
      keepalive: new Blob([text]).size < KEEP_ALIVE_BYTES,
    })
    const data = (await res.json()) as { intake?: Intake; error?: string }
    return res.ok && data.intake
      ? { ok: true, intake: data.intake }
      : { ok: false, error: data.error ?? `http_${res.status}` }
  } catch {
    return { ok: false, error: "no_connection" }
  }
}

export const saveIntake = (programme: string, changes: IntakeChanges) =>
  post(programme, "save", changes)

/** After the browser has uploaded the file: Lynx reads it (about 20 seconds). */
export const addDocument = (
  programme: string,
  document: "cv" | "linkedin",
  file: { path: string; fileName: string; sizeBytes: number; mediaType?: string }
) => post(programme, document, file)

export const readDocuments = (programme: string, withoutLynx: boolean) =>
  post(programme, "read", { withoutLynx })

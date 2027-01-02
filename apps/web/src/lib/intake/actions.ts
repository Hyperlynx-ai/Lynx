"use server"

import { revalidatePath } from "next/cache"

import { apiFetchAsUser } from "@/lib/api/server"
import type { Intake } from "@/lib/intake/api"
import type { IntakeResult } from "@/lib/intake/requests"

/** Steps that move a customer on: all their pages show it. */
async function move(
  method: "POST" | "PUT",
  programme: string,
  path: string,
  body?: unknown
): Promise<IntakeResult> {
  const res = await apiFetchAsUser(
    `/me/programmes/${encodeURIComponent(programme)}/intake${path}`,
    {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }
  )
  const data = (await res.json().catch(() => null)) as {
    intake?: Intake
    error?: string
  } | null
  revalidatePath("/app", "layout")
  if (res.ok && data?.intake) return { ok: true, intake: data.intake }
  return { ok: false, error: data?.error ?? `http_${res.status}` }
}

export async function startIntake(programme: string, mayContact: boolean) {
  return move("POST", programme, "", { processing: true, mayContact })
}

export async function sendIntake(programme: string) {
  return move("POST", programme, "/submit")
}

export async function answerQuestion(programme: string, question: string, answer: string) {
  return move("POST", programme, `/questions/${encodeURIComponent(question)}`, { answer })
}

export async function setMayContact(programme: string, mayContact: boolean) {
  return move("PUT", programme, "/may-contact", { mayContact })
}

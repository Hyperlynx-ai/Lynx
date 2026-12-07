import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { expect, test } from "@playwright/test"

import { onboardedCandidate } from "./helpers"

// Chromium's fake camera (a moving test pattern) and microphone (a beep),
// allowed without the permission prompt.
test.use({
  launchOptions: {
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  },
  permissions: ["camera", "microphone"],
})

/**
 * Whether the local API can start a real interview. When it can, clicking
 * Start would send Lynx (Gemini Live) to a LiveKit room, which these tests
 * must never do: the owner tests the live room by hand.
 */
function liveKitConfigured() {
  if (process.env.LIVEKIT_URL) return true
  const file = join(import.meta.dirname, "..", "..", "api", ".env.local")
  return existsSync(file) && /^LIVEKIT_URL=\S/m.test(readFileSync(file, "utf8"))
}

/** Roadmap 5.2: choosing an interview, consent and the camera check. */
test("a candidate sets up a practice interview", async ({ page }) => {
  test.setTimeout(120_000)
  await onboardedCandidate(page, "Ira Interview", "interviews")

  await page.getByRole("link", { name: "Interviews", exact: true }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Interviews")
  await expect(page.getByText("3 of 3 left today")).toBeVisible()
  await expect(page.getByText("No interviews yet.")).toBeVisible()

  await page.getByText("Technical", { exact: true }).click()
  await page.getByRole("button", { name: "Set up interview" }).click()
  await expect(page).toHaveURL(/\/app\/interviews\/new\?kind=practice&track=technical$/)

  // Consent: practice is private, and nothing starts without agreeing.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Before you start")
  await expect(page.getByText("Practice interviews are private")).toBeVisible()
  await expect(page.getByLabel("Share my results with recruiters")).toHaveCount(0)
  const next = page.getByRole("button", { name: "Check camera and microphone" })
  await expect(next).toBeDisabled()
  await page.getByText("I agree that Lynx hears and sees me during this interview").click()
  await next.click()

  // The camera check sees the fake camera.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Check your camera and microphone"
  )
  const checks = page.getByRole("list", { name: "Checks" })
  await expect(checks.getByRole("listitem").filter({ hasText: /^Camera/ })).toContainText("Working")
  const start = page.getByRole("button", { name: "Start interview" })
  await expect(start).toBeEnabled()

  if (liveKitConfigured()) return
  // Without LiveKit the API refuses, and the page says so instead of failing.
  await start.click()
  await expect(page.getByText("The interview didn't start")).toBeVisible()
  await expect(page.getByText("Interviews aren't switched on yet.")).toBeVisible()
})

test("interview links that don't fit go somewhere sensible", async ({ page }) => {
  await onboardedCandidate(page, "Ivo Interview", "interview-links")

  // An interview kind you can't choose here goes back to the list.
  await page.goto("/app/interviews/new?kind=job&track=technical")
  await expect(page).toHaveURL(/\/app\/interviews$/)

  // Someone else's (or no) interview.
  await page.goto("/app/interviews/00000000-0000-4000-8000-000000000000")
  await expect(page.getByText("This interview doesn't exist.")).toBeVisible()
})

import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { expect, test } from "@playwright/test"

import {
  logIn,
  logOut,
  makeAdmin,
  onboardedCandidate,
  PASSWORD,
  seedScoredInterview,
  signUp,
  testEmail,
} from "./helpers"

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

/** Roadmap 5.4: the scorecard, the badge, and an interview too short to score. */
test("a candidate reads their scorecard", async ({ page }) => {
  const email = await onboardedCandidate(page, "Sana Score", "scorecard")
  const id = await seedScoredInterview(email)
  const short = await seedScoredInterview(email, { kind: "practice", scored: false })

  await page.goto("/app/interviews")
  await expect(page.getByText("Lynx Verified", { exact: true })).toBeVisible()
  await expect(page.getByRole("row").filter({ hasText: "Verification" })).toContainText("76")

  await page.goto(`/app/interviews/${id}`)
  await expect(page.getByText(/^Lynx Verified until /)).toBeVisible()
  await expect(page.getByText("Scores shared with recruiters")).toBeVisible()
  await expect(page.getByRole("img", { name: "Field knowledge: 4 out of 5" })).toBeVisible()
  await expect(page.getByRole("img", { name: "Problem solving: 3 out of 5" })).toBeVisible()
  await expect(
    page.getByText("You said: “I used window functions to compute week-over-week change”")
  ).toBeVisible()
  await expect(page.getByRole("heading", { name: "What to work on" })).toBeVisible()
  await expect(page.getByText("Name the users and what changed.")).toBeVisible()

  await page.goto(`/app/interviews/${short}`)
  await expect(page.getByText("Too short to score.")).toBeVisible()
})

/** Roadmap 5.5: watching the recording and changing what recruiters see. */
test("a candidate watches their recording and chooses who sees it", async ({ page }) => {
  const email = await onboardedCandidate(page, "Rae Recording", "recording")
  const id = await seedScoredInterview(email, { recording: "ready" })
  const gone = await seedScoredInterview(email, { recording: "deleted" })

  await page.goto(`/app/interviews/${id}`)
  const video = page.getByLabel("Recording of the interview")
  await expect(video).toBeVisible()
  await expect(video).toHaveAttribute("src", /\/storage\/v1\/object\/sign\/interview-recordings\//)
  await expect(
    page.getByText(/^Kept until .+, then deleted\. You and the Hyperlynx team/)
  ).toBeVisible()

  // Results are shared; the recording only when the candidate says so.
  const results = page.getByLabel("Share my results with recruiters")
  const recording = page.getByLabel("Also share the recording")
  await expect(results).toBeChecked()
  await expect(recording).not.toBeChecked()
  await page.getByText("Also share the recording", { exact: true }).click()
  await expect(recording).toBeChecked()
  await page.reload()
  await expect(page.getByText(/and so can recruiters you apply to\.$/)).toBeVisible()
  await expect(recording).toBeChecked()

  // Not sharing results stops sharing the recording too.
  await page.getByText("Share my results with recruiters", { exact: true }).click()
  await expect(results).not.toBeChecked()
  await expect(recording).not.toBeChecked()
  await expect(recording).toBeDisabled()
  await page.reload()
  await expect(page.getByText("Not shared", { exact: true }).first()).toBeVisible()
  await expect(page.getByText("Scores shared with recruiters")).toHaveCount(0)

  await page.goto(`/app/interviews/${gone}`)
  await expect(page.getByText("The recording was deleted.")).toBeVisible()
})

/** Roadmap 5.6: what proctoring noted, the badge on hold, and the admin's review. */
test("flagged moments hold the badge until an admin clears them", async ({ page }) => {
  test.setTimeout(120_000)
  const email = await onboardedCandidate(page, "Pia Proctor", "proctoring")
  const id = await seedScoredInterview(email, {
    proctoring: {
      integrity: "needs_review",
      events: [
        { kind: "phone", at: 70, durationS: 6, snapshot: true },
        { kind: "tab_hidden", at: 300, durationS: 12 },
      ],
    },
  })
  const clear = await seedScoredInterview(email, { proctoring: { integrity: "clear" } })

  await page.goto(`/app/interviews/${id}`)
  await expect(page.getByRole("heading", { name: "Integrity" })).toBeVisible()
  await expect(page.getByText("Under review", { exact: true })).toBeVisible()
  await expect(page.getByText("Lynx Verified after review")).toBeVisible()
  await expect(page.getByText("Phone in view")).toBeVisible()
  await expect(page.getByText("Left the interview tab")).toBeVisible()
  const picture = page.getByRole("img", { name: "Camera at 01:10: phone in view" })
  await expect(picture).toHaveAttribute(
    "src",
    /\/storage\/v1\/object\/sign\/proctoring-snapshots\//
  )
  await expect(page.getByText(/Pictures are kept until .+, then deleted\.$/)).toBeVisible()

  await page.goto(`/app/interviews/${clear}`)
  await expect(page.getByText("Nothing unusual was noted.")).toBeVisible()
  await expect(page.getByText(/^Lynx Verified until /)).toBeVisible()
  await logOut(page)

  // An admin finds it in the queue, can't uphold without a note, and clears it.
  const adminEmail = testEmail("proctoring-admin")
  await signUp(page, "/signup", { name: "Ari Admin", email: adminEmail })
  await expect(page).toHaveURL(/\/app\/onboarding$/)
  await makeAdmin(adminEmail)
  await logIn(page, "/login", adminEmail, PASSWORD)
  await expect(page).not.toHaveURL(/\/login$/)
  await page.goto("/admin/interviews")
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Interview reviews")
  await page.locator(`a[href="/admin/interviews/${id}"]`).click()
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Pia Proctor")
  await expect(page.getByText("Phone in view")).toBeVisible()
  await page.getByRole("button", { name: "Uphold", exact: true }).click()
  await page.getByRole("button", { name: "Uphold the flags" }).click()
  await expect(page.getByText("Write the note first: the candidate reads why.")).toBeVisible()
  await page.getByRole("button", { name: "Keep" }).click()
  await page.getByRole("button", { name: "Clear the flags" }).click()
  await expect(page.getByRole("button", { name: "Uphold instead" })).toBeVisible()
  await expect(page.getByText(/^Cleared /)).toBeVisible()
  await logOut(page)

  // The candidate sees the decision, and the badge.
  await logIn(page, "/login", email, PASSWORD)
  await expect(page).toHaveURL(/\/app$/)
  await page.goto(`/app/interviews/${id}`)
  await expect(page.getByText("Cleared after review")).toBeVisible()
  await expect(page.getByText(/^Lynx Verified until /)).toBeVisible()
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

import { expect, test } from "@playwright/test"

import {
  approveCompany,
  onboardedCandidate,
  publishJob,
  recruiterWithCompany,
  seedParsedCv,
  seedScoredInterview,
} from "./helpers"

/**
 * Phase 4 "done when": an approved recruiter posts a job, a candidate
 * applies, and the recruiter moves the application through the pipeline.
 */
test("a candidate applies and the recruiter moves the application through the pipeline", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000)
  const title = `Pipeline Analyst ${Date.now()}`
  const question = "Can you start in January?"

  // The recruiter's company is approved and the job is live.
  const { domain } = await recruiterWithCompany(page, "Rita Recruiter", "Harbour Data")
  await approveCompany(domain)
  await publishJob(page, { title, country: "NL", question })

  // A candidate in the Netherlands with a CV applies.
  const candidate = await browser.newPage()
  const email = await onboardedCandidate(candidate, "Nia Candidate", "applies")
  await seedParsedCv(email)
  // ...who shares a scored verification interview (5.4) and its recording (5.5).
  await seedScoredInterview(email, {
    recording: "ready",
    shareRecording: true,
    proctoring: { integrity: "minor", events: [{ kind: "focus_lost", at: 200, durationS: 9 }] },
  })
  await candidate.goto("/app/opportunities?affiliated=1")
  await candidate.getByRole("link", { name: `View and apply: ${title}` }).click()
  await candidate.getByRole("link", { name: "Apply now" }).click()
  await expect(candidate.getByRole("heading", { level: 1 })).toHaveText(`Apply for ${title}`)
  await expect(candidate.getByLabel("CV to send")).toContainText("Original (Sample CV.pdf)")
  await expect(candidate.getByText("What Harbour Data will see")).toBeVisible()
  await candidate.getByRole("button", { name: "Send application" }).click()
  await expect(candidate.getByText("Answer this question in a few words.")).toBeVisible()
  await candidate.getByLabel(question).fill("Yes, from 5 January.")
  await candidate.getByLabel("Note to Harbour Data").fill("I build logistics reports today.")
  await candidate.getByRole("button", { name: "Send application" }).click()
  await expect(candidate).toHaveURL(/\/app\/applications\?applied=1$/)
  const card = candidate.getByRole("listitem").filter({ hasText: title })
  await expect(card.getByText("Applied", { exact: true })).toBeVisible()

  // The recruiter hears about it and opens the applicant.
  await page.goto("/recruiter")
  await expect(page.getByRole("link", { name: /Notifications, \d+ unread/ })).toBeVisible()
  await page.goto("/recruiter/notifications")
  await page.getByRole("link", { name: `New: Nia Candidate applied for ${title}` }).click()
  await expect(page).toHaveURL(/\/recruiter\/jobs\/[0-9a-f-]{36}\/applicants$/)
  const newColumn = page.getByRole("region", { name: /^New/ })
  await newColumn.getByRole("link", { name: "Nia Candidate" }).click()
  const drawer = page.getByRole("dialog", { name: "Nia Candidate" })
  await expect(drawer.getByRole("link", { name: email })).toBeVisible()
  await expect(drawer.getByText("Yes, from 5 January.")).toBeVisible()
  await expect(drawer.getByText("I build logistics reports today.")).toBeVisible()
  await expect(drawer.getByRole("button", { name: "Download CV" })).toBeVisible()
  // Lynx's verification interview: the badge and scores, never the coaching.
  await expect(drawer.getByText("Lynx Verified", { exact: true })).toBeVisible()
  // Proctoring (5.6): the summary, never the flagged moments.
  await expect(drawer.getByText("Minor integrity flags")).toBeVisible()
  await expect(drawer.getByText("Used another window")).toHaveCount(0)
  await expect(drawer.getByRole("img", { name: "Field knowledge: 4 out of 5" })).toBeVisible()
  await expect(drawer.getByText(/window functions/)).toHaveCount(0)
  await expect(drawer.getByLabel("Recording of the candidate's interview")).toHaveAttribute(
    "src",
    /\/storage\/v1\/object\/sign\/interview-recordings\//
  )
  await drawer.getByRole("button", { name: "Shortlist" }).click()
  await expect(drawer.getByText("Shortlisted", { exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(
    page.getByRole("region", { name: /^Shortlisted/ }).getByRole("link", { name: "Nia Candidate" })
  ).toBeVisible()
  await page.goto(page.url() + "?view=table")
  await expect(page.getByRole("row").filter({ hasText: "Nia Candidate" })).toContainText(
    "Shortlisted"
  )

  // The candidate sees the new stage and a notification.
  await candidate.goto("/app/applications")
  await expect(
    candidate
      .getByRole("listitem")
      .filter({ hasText: title })
      .getByText("Shortlisted", { exact: true })
  ).toBeVisible()
  await expect(candidate.getByRole("link", { name: /Notifications, \d+ unread/ })).toBeVisible()
  await candidate.goto("/app/notifications")
  await expect(candidate.getByText(`You're shortlisted for ${title}`)).toBeVisible()

  // The candidate withdraws; the recruiter can't move it any more.
  await candidate.goto("/app/applications")
  const mine = candidate.getByRole("listitem").filter({ hasText: title })
  await mine.getByRole("button", { name: "Withdraw" }).click()
  await mine.getByRole("button", { name: /^Withdraw from / }).click()
  await expect(mine.getByText("Withdrawn", { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole("link", { name: "Nia Candidate" }).click()
  await expect(
    page.getByRole("dialog").getByText("Nia Candidate withdrew this application")
  ).toBeVisible()
  await expect(page.getByRole("dialog").getByRole("button", { name: "Mark as hired" })).toHaveCount(
    0
  )
  await candidate.close()
})

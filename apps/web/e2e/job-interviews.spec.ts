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
 * Chunk 5.7 "done when": a job asks for a Lynx interview, the candidate takes
 * it before applying (seeded here: the e2e stack has no LiveKit or AI
 * service), and the recruiter sees its scores and integrity summary with the
 * application, never the transcript or coaching. Practice works for any job.
 */
test("a job's Lynx interview comes before applying, and its scores go with the application", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000)
  const title = `Interview Analyst ${Date.now()}`

  const { domain } = await recruiterWithCompany(page, "Rita Recruiter", "Harbour Data")
  await approveCompany(domain)
  await publishJob(page, { title, country: "NL", requireInterview: true })

  const candidate = await browser.newPage()
  const email = await onboardedCandidate(candidate, "Nia Candidate", "job-interview")
  await seedParsedCv(email)

  // The job's page: the interview first, and practice for the job.
  await candidate.goto("/app/opportunities?affiliated=1")
  await candidate.getByRole("link", { name: `View and apply: ${title}` }).click()
  await expect(candidate).toHaveURL(/\/app\/opportunities\/[0-9a-f-]{36}$/)
  const jobUrl = candidate.url()
  await expect(candidate.getByText(/asks for a 12-minute Lynx interview/)).toBeVisible()
  await expect(candidate.getByRole("link", { name: "Apply now" })).toHaveCount(0)
  await expect(candidate.getByRole("heading", { name: "Practise for this job" })).toBeVisible()

  // Practice for the job: private, from the job's description.
  await candidate.getByRole("link", { name: "Start a practice interview" }).click()
  await expect(
    candidate.getByText(`A practice interview for ${title} at Harbour Data.`, { exact: false })
  ).toBeVisible()
  await expect(
    candidate.getByText("Practice interviews are private: recruiters never see them.")
  ).toBeVisible()
  await candidate.goBack()

  // The job's own interview: recorded, proctored, one try, and what the company sees.
  await candidate.getByRole("link", { name: "Take the Lynx interview" }).click()
  await expect(candidate).toHaveURL(/\/app\/interviews\/new\?kind=job&track=job&job=/)
  await expect(
    candidate.getByText(`The Lynx interview for ${title} at Harbour Data.`, { exact: false })
  ).toBeVisible()
  await expect(
    candidate.getByText(
      /When you apply, Harbour Data sees your overall score, your five skill scores/
    )
  ).toBeVisible()
  await expect(candidate.getByText(/You get one try for this job/)).toBeVisible()
  await expect(candidate.getByLabel(/this interview is recorded and proctored/)).toBeVisible()

  // Applying waits for the interview.
  await candidate.goto(`${jobUrl}/apply`)
  await expect(
    candidate.getByRole("heading", { name: "Take the Lynx interview first" })
  ).toBeVisible()
  await expect(candidate.getByRole("button", { name: "Send application" })).toHaveCount(0)

  // The candidate took it (seeded, scored and proctored).
  await seedScoredInterview(email, {
    kind: "job",
    job: title,
    proctoring: { integrity: "clear" },
  })
  await candidate.goto("/app/interviews")
  await candidate.getByRole("link", { name: title }).click()
  await expect(candidate.getByRole("heading", { level: 1 })).toHaveText(`Interview for ${title}`)
  await expect(candidate.getByText("Goes with your application")).toBeVisible()
  await expect(
    candidate.getByRole("img", { name: "Knowledge for the role: 4 out of 5" })
  ).toBeVisible()
  await candidate.getByRole("link", { name: "Continue your application" }).click()
  await expect(candidate.getByText("Your Lynx interview goes with this application")).toBeVisible()
  await candidate.getByRole("button", { name: "Send application" }).click()
  await expect(candidate).toHaveURL(/\/app\/applications\?applied=1$/)

  // The job's page no longer offers the interview.
  await candidate.goto(jobUrl)
  await expect(candidate.getByRole("link", { name: "Take the Lynx interview" })).toHaveCount(0)
  await expect(candidate.getByRole("link", { name: "See your applications" })).toBeVisible()

  // The recruiter sees the scores and the integrity summary, nothing else.
  await page.goto("/recruiter/notifications")
  await page.getByRole("link", { name: `New: Nia Candidate applied for ${title}` }).click()
  await page
    .getByRole("region", { name: /^New/ })
    .getByRole("link", { name: "Nia Candidate" })
    .click()
  const drawer = page.getByRole("dialog", { name: "Nia Candidate" })
  await expect(drawer.getByRole("heading", { name: "Lynx interview for this job" })).toBeVisible()
  await expect(drawer.getByText("Integrity checks clear")).toBeVisible()
  await expect(
    drawer.getByRole("img", { name: "Knowledge for the role: 4 out of 5" })
  ).toBeVisible()
  await expect(drawer.getByText(/window functions/)).toHaveCount(0)
  await expect(drawer.getByText(/Name the users and what changed/)).toHaveCount(0)
  await expect(drawer.getByLabel("Recording of the candidate's interview")).toHaveCount(0)
  await candidate.close()
})

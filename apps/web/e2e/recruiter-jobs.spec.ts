import { expect, test } from "@playwright/test"

import { approveCompany, onboardedCandidate, recruiterWithCompany } from "./helpers"

const DESCRIPTION = [
  "You'll turn shipment data into weekly reports for the operations team in Amsterdam.",
  "",
  "What you'll do:",
  "- Build dashboards in Power BI",
  "- Answer questions from warehouse managers",
].join("\n")

test.describe("job posting", () => {
  test("a pending company drafts; once approved it publishes to the candidate feed", async ({
    page,
    browser,
  }) => {
    const { domain } = await recruiterWithCompany(page, "Rita Recruiter", "Canal Freight")
    const title = `Freight Data Analyst ${Date.now()}`

    await page.goto("/recruiter/jobs/new")
    await expect(page.getByText("Publishing opens after approval")).toBeVisible()
    await expect(page.getByRole("button", { name: "Publish job" })).toHaveCount(0)
    await page.getByLabel("Job title").fill(title)
    await page.getByLabel("Field of work").selectOption("data_ai")
    await page.getByLabel("Country", { exact: true }).selectOption("NL")
    await page.getByLabel("City").fill("Amsterdam")
    await page.getByLabel("From", { exact: true }).fill("3000")
    await page.getByLabel("To", { exact: true }).fill("4500")
    await page.getByLabel("Currency").selectOption("EUR")
    await page.getByLabel("Job description").fill(DESCRIPTION)
    await page.getByRole("button", { name: "Add a question" }).click()
    await page.getByLabel("Question 1").fill("Can you start within a month?")
    await page.getByRole("button", { name: "Save draft" }).click()
    await expect(page).toHaveURL(/\/recruiter\/jobs\/[0-9a-f-]{36}\?saved=draft$/)
    await expect(page.getByText("Draft saved.")).toBeVisible()

    // Approved: publish it.
    await approveCompany(domain)
    await page.reload()
    await page.getByRole("button", { name: "Publish job" }).click()
    await expect(
      page.getByText("Published. Candidates see it in their opportunities now.")
    ).toBeVisible()
    await page.goto("/recruiter/jobs")
    await expect(page.getByRole("row").filter({ hasText: title })).toContainText("Published")

    // A candidate in the Netherlands finds it with "Affiliated only".
    const candidate = await browser.newPage()
    await onboardedCandidate(candidate, "Nia Candidate", "jobs-feed")
    await candidate.goto("/app/opportunities?affiliated=1")
    const card = candidate.getByRole("listitem").filter({ hasText: title })
    await expect(card.getByText("Affiliated")).toBeVisible()
    await expect(card.getByText("via Hyperlynx")).toBeVisible()
    await card.getByRole("link", { name: `View and apply: ${title}` }).click()
    await expect(candidate.getByRole("heading", { level: 1 })).toHaveText(title)
    await expect(candidate.getByText("EUR 3,000–4,500 a month")).toBeVisible()
    await expect(candidate.getByRole("heading", { name: "What you'll do" })).toBeVisible()
    await expect(candidate.getByText("Build dashboards in Power BI")).toBeVisible()
    await expect(candidate.getByText("Can you start within a month?")).toBeVisible()
    const jobUrl = candidate.url()

    // Closing takes it out of the feed.
    await page.getByRole("link", { name: title, exact: true }).click()
    await page.getByRole("button", { name: "Close job" }).click()
    await page.getByRole("button", { name: /^Close / }).click()
    await expect(page.getByText("Closed. It left the candidate feed.")).toBeVisible()
    await candidate.goto(jobUrl)
    await expect(candidate.getByText("This job is no longer open.")).toBeVisible()
    await candidate.close()
  })

  test("publishing needs a real description", async ({ page }) => {
    const { domain } = await recruiterWithCompany(page, "Sam Short", "Brief Things")
    await approveCompany(domain)
    await page.goto("/recruiter/jobs/new")
    await page.getByLabel("Job title").fill("Office Assistant")
    await page.getByLabel("Field of work").selectOption("operations")
    await page.getByLabel("Country", { exact: true }).selectOption("AE")
    await page.getByLabel("Job description").fill("Help the office.")
    await page.getByRole("button", { name: "Publish job" }).click()
    await expect(page.getByText(/Write a description of at least 100 characters/)).toBeVisible()
    await expect(page).toHaveURL(/\/recruiter\/jobs\/new$/)
  })
})

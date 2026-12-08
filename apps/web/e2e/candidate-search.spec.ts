import { expect, test } from "@playwright/test"

import {
  approveCompany,
  onboardedCandidate,
  recruiterWithCompany,
  seedParsedCv,
  seedSearchListing,
} from "./helpers"

/**
 * Phase 6.2: a candidate who chose to be visible shows up in an approved
 * recruiter's search, by first name and initial, with no contact details.
 * The e2e stack has no AI service, so the search matches keywords.
 */
test("an approved recruiter finds a visible candidate", async ({ page, browser }) => {
  test.setTimeout(180_000)
  // A word only this test's candidate has (letters only, so it stays one search term).
  const word = `harbour${Date.now().toString(36).replace(/[0-9]/g, "q")}`

  // A candidate with a CV chooses to be visible to recruiters.
  const candidate = await browser.newPage()
  const email = await onboardedCandidate(candidate, "Nia Candidate", "searchable")
  await seedParsedCv(email)
  await candidate.goto("/app/settings")
  await candidate.getByText("Let approved recruiters find my profile").click()
  await candidate.getByRole("button", { name: "Save choices" }).click()
  await expect(candidate.getByText("Saved.")).toBeVisible()
  await candidate.reload()
  await expect(candidate.getByText("Lynx is adding you to recruiter search")).toBeVisible()

  // The index run lists them.
  await seedSearchListing(email, {
    headline: "Data analyst for port logistics",
    skills: ["sql", "tableau", "python"],
    years: 4.5,
    document: `Target roles: Data Analyst\nSkills: sql, tableau, python\nExperience: Analyst at ${word} Ports`,
  })
  await candidate.reload()
  await expect(candidate.getByText("Recruiters can find you in search")).toBeVisible()

  // A recruiter whose company waits for approval can't search yet.
  const { domain } = await recruiterWithCompany(page, "Sam Searcher", "Search Harbour")
  await page
    .getByRole("navigation", { name: "recruiter navigation" })
    .getByRole("link", { name: "Candidates" })
    .click()
  await expect(page).toHaveURL(/\/recruiter\/search$/)
  await expect(page.getByText("Search opens once your company is approved")).toBeVisible()

  // Once approved, they find the candidate.
  await approveCompany(domain)
  await page.reload()
  await page.getByLabel("Who are you looking for?").fill(word)
  await page.getByRole("button", { name: "Search", exact: true }).click()
  await expect(page).toHaveURL(/\/recruiter\/search\?q=/)
  if (process.env.CI) await expect(page.getByText("Matched by keywords")).toBeVisible()
  const results = page.getByRole("list", { name: "Candidates" })
  const card = results.getByRole("listitem").filter({ hasText: "Nia C." })
  await expect(card).toHaveCount(1)
  await expect(card.getByText("Data analyst for port logistics")).toBeVisible()
  await expect(card.getByText("4.5 years of experience")).toBeVisible()
  await expect(card.getByText("tableau", { exact: true })).toBeVisible()
  await expect(card.getByText("Wants to work in Netherlands")).toBeVisible()
  // Never the full name or contact details in search.
  await expect(page.getByText("Nia Candidate")).toHaveCount(0)
  await expect(page.getByText(email)).toHaveCount(0)

  // Filters narrow the results: they have no Lynx Verified interview.
  await page.getByText("Lynx Verified", { exact: true }).click()
  await page.getByRole("button", { name: "Search", exact: true }).click()
  await expect(page).toHaveURL(/verified=1/)
  await expect(page.getByText("No candidates match yet.")).toBeVisible()
})

import { expect, test } from "@playwright/test"

import {
  approveCompany,
  onboardedCandidate,
  publishJob,
  recruiterWithCompany,
  seedParsedCv,
  seedSearchListing,
} from "./helpers"

/**
 * Phase 6.3: a recruiter shortlists a candidate from search (no view used),
 * opens the full profile (one of 50 views a day; contact details only when the
 * candidate shares them), invites them to apply for an open job (the
 * candidate is notified), and manages the shortlist.
 */
test("a recruiter shortlists, opens and invites a candidate", async ({ page, browser }) => {
  test.setTimeout(300_000)
  // Random letters: keyword search matches loosely, so earlier runs' words must differ a lot.
  const word = `quay${Array.from({ length: 10 }, () => "bcdfghjkmnpqrstvwxz"[Math.floor(Math.random() * 19)]).join("")}`
  // A first name only this run has: with the AI service running, search ranks
  // by meaning and also returns earlier runs' look-alike candidates.
  const first = `Ola${word.slice(4, 9)}`
  const short = `${first} P.`

  // A visible candidate with a CV, listed by the index run; contact details private.
  const candidate = await browser.newPage()
  const email = await onboardedCandidate(candidate, `${first} Profile`, "profile")
  await seedParsedCv(email)
  await candidate.goto("/app/settings")
  await candidate.getByText("Let approved recruiters find my profile").click()
  await candidate.getByRole("button", { name: "Save choices" }).click()
  await expect(candidate.getByText("Saved.")).toBeVisible()
  await seedSearchListing(email, {
    headline: "Data analyst for port logistics",
    skills: ["sql", "tableau", "python"],
    years: 4.5,
    document: `Target roles: Data Analyst\nSkills: sql, tableau, python\nExperience: Analyst at ${word} Ports`,
  })

  // An approved recruiter with an open job finds them.
  const { domain } = await recruiterWithCompany(page, "Pia Profiles", "Profile Harbour")
  await approveCompany(domain)
  const title = `Port data analyst ${Date.now()}`
  await publishJob(page, { title, country: "NL" })
  await page.goto(`/recruiter/search?${new URLSearchParams({ q: word })}`)
  const card = page
    .getByRole("list", { name: "Candidates" })
    .getByRole("listitem")
    .filter({ hasText: short })
  await expect(card).toHaveCount(1)
  await expect(page.getByText(/0 of 50 profile views used/)).toBeVisible()
  // Lynx's re-rank reorders the cards when it lands (at once without the AI service).
  await expect(page.getByText("lynx is reading the top profiles")).toHaveCount(0, {
    timeout: 120_000,
  })

  // Shortlisting from the card uses no view.
  await card.getByRole("button", { name: `Add ${short} to a shortlist` }).click()
  await card.getByLabel("New shortlist").fill("Port analysts")
  await card.getByRole("button", { name: "Create and add" }).click()
  await expect(card.getByText("Added")).toBeVisible()

  // The full profile: full name, the CV, one view used, contact details private.
  await card.getByRole("link", { name: `View ${short}'s profile` }).click()
  await expect(page).toHaveURL(/\/recruiter\/candidates\/[0-9a-f-]{36}\?search=/)
  await expect(page.getByRole("heading", { level: 1, name: `${first} Profile` })).toBeVisible()
  await expect(page.getByText(/1 of 50 profile views used/)).toBeVisible()
  await expect(page.getByText(`${first} keeps their contact details private.`)).toBeVisible()
  await expect(page.getByText(email)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Download CV" })).toBeVisible()
  await expect(page.getByLabel("Port analysts")).toBeChecked()

  // Invite to apply: the candidate gets a notification with the job.
  await page.getByLabel("Job", { exact: true }).selectOption({ label: title })
  await page.getByRole("button", { name: "Invite to apply" }).click()
  await expect(page.getByText(`Invited to ${title}`)).toBeVisible()
  await candidate.goto("/app/notifications")
  await expect(
    candidate.getByText(`Profile Harbour invites you to apply for ${title}`)
  ).toBeVisible()

  // Once they share contact details the recruiter sees them; reopening uses no view.
  await candidate.goto("/app/settings")
  await candidate.getByText("Also show them my email and phone").click()
  await candidate.getByRole("button", { name: "Save choices" }).click()
  await expect(candidate.getByText("Saved.")).toBeVisible()
  await page.reload()
  await expect(page.getByRole("link", { name: email })).toBeVisible()
  await expect(page.getByText("Opened in the last 24 hours, so this uses no view.")).toBeVisible()
  await expect(page.getByText(/1 of 50 profile views used/)).toBeVisible()
  await expect(page.getByText(`Invited to apply for ${title}`)).toBeVisible()

  // The shortlist: take them off, then delete it.
  await page
    .getByRole("navigation", { name: "recruiter navigation" })
    .getByRole("link", { name: "Shortlists" })
    .click()
  await expect(page.getByRole("row").filter({ hasText: "Port analysts" })).toContainText("1")
  await page.getByRole("link", { name: "Port analysts" }).click()
  const entry = page
    .getByRole("list", { name: "Candidates" })
    .getByRole("listitem")
    .filter({ hasText: short })
  await entry.getByRole("button", { name: "Remove", exact: true }).click()
  await entry.getByRole("button", { name: `Remove ${short}` }).click()
  await expect(page.getByText("No one on this shortlist yet.")).toBeVisible()
  await page.getByRole("button", { name: "Delete shortlist" }).click()
  await page.getByRole("button", { name: "Delete Port analysts" }).click()
  await expect(page).toHaveURL(/\/recruiter\/shortlists$/)
  await expect(page.getByText("No shortlists yet.")).toBeVisible()
})

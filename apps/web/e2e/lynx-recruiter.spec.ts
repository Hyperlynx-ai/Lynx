import { expect, test } from "@playwright/test"

import {
  approveCompany,
  postedJob,
  publishJob,
  recruiterWithCompany,
  seedLynxChat,
} from "./helpers"

/** Phase 7.4: Ask Lynx for recruiters, its page, and the cards it leaves. */
test("a recruiter asks Lynx in the panel and opens its page", async ({ page }) => {
  const { email } = await recruiterWithCompany(page, "Rana Recruits", "Lynx Harbour")

  await page.getByRole("button", { name: "Ask Lynx" }).click()
  const panel = page.getByRole("dialog")
  await expect(panel.getByRole("button", { name: "How are my jobs doing?" })).toBeVisible()
  await expect(panel.getByText("Read the CV and answers yourself")).toBeVisible()
  const box = panel.getByRole("textbox", { name: "Message Lynx" })
  await box.fill("How are my jobs doing?")
  await box.press("Enter")
  // A reply (AI service running) or a clear message with the text back in
  // the box (CI has no AI service).
  const failed = panel.getByRole("alert").filter({ hasText: "Lynx couldn't answer" })
  const answered = page.getByRole("dialog", { name: "How are my jobs doing?" })
  await expect(failed.or(answered)).toBeVisible({ timeout: 90_000 })
  if (await failed.isVisible()) await expect(box).toHaveValue("How are my jobs doing?")

  // A search whose results are gone says so; Lynx's links stay in the recruiter's area.
  await seedLynxChat(
    email,
    "Nurses in Dubai",
    ["Find ICU nurses in Dubai", "See [Candidates](/recruiter/search), not [this](/app/cv)."],
    [
      {
        kind: "candidates",
        searchId: "0c9d2a6e-4f1b-4e7a-9c3d-1a2b3c4d5e01",
        query: "ICU nurse in Dubai",
        postingId: null,
        total: 4,
        items: null,
      },
    ],
    "recruiter"
  )
  await page.goto("/recruiter/lynx")
  await expect(page.getByRole("heading", { level: 1, name: "Lynx" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Ask Lynx" })).toHaveCount(0)
  await page.getByRole("button", { name: /Nurses in Dubai/ }).click()
  await expect(page).toHaveURL(/\/recruiter\/lynx\?chat=[0-9a-f-]{36}$/)
  const log = page.getByRole("log")
  await expect(log.getByRole("link", { name: "Candidates", exact: true })).toHaveAttribute(
    "href",
    "/recruiter/search"
  )
  await expect(log.getByRole("link", { name: "this" })).toHaveCount(0)
  const found = page.getByRole("region", { name: "Candidates Lynx found" })
  await expect(found.getByText("These results are no longer kept.")).toBeVisible()
  await expect(found.getByRole("link", { name: "Search again" })).toHaveAttribute(
    "href",
    "/recruiter/search?q=ICU+nurse+in+Dubai"
  )
})

test("a recruiter saves a job Lynx drafted and applies a description beside the form", async ({
  page,
}) => {
  test.setTimeout(120_000)
  const title = `Port Analyst ${Date.now()}`
  const { email, domain } = await recruiterWithCompany(page, "Rami Recruits", "Cards Harbour")
  await approveCompany(domain)
  await publishJob(page, { title, country: "NL" })
  const job = await postedJob(title)
  const rewritten = `${job.description}\n\nWhat you'll bring:\n- SQL and a calm head in busy weeks`
  // Long enough that a phone has to scroll to the cards.
  const reply = [
    ...Array<string>(12).fill("A clinic nurse looks after patients."),
    "Both are below.",
  ].join("\n\n")
  await seedLynxChat(
    email,
    "Two jobs",
    ["Draft a nurse job and improve my analyst job", reply],
    [
      {
        kind: "job_draft",
        job: {
          title: "Clinic Nurse",
          employmentType: "full_time",
          seniority: "mid",
          field: "healthcare",
          country: "AE",
          city: "Dubai",
          remote: false,
          description: "You'll look after patients in our Dubai clinic.",
        },
        leftOut: ["an age limit"],
        status: "proposed",
      },
      {
        kind: "job_edit",
        postingId: job.id,
        title,
        live: true,
        updatedAt: job.updated_at,
        before: job.description,
        after: rewritten,
        leftOut: [],
        status: "proposed",
      },
    ],
    "recruiter"
  )

  // The job's page, with Lynx's panel beside its form.
  await page.goto(`/recruiter/jobs/${job.id}`)
  const description = page.getByLabel("Job description")
  await expect(description).toHaveValue(job.description)
  await page.getByRole("button", { name: "Ask Lynx" }).click()
  const edit = page.getByRole("region", { name: `Description Lynx rewrote: ${title}` })
  await expect(edit.getByText("This job is live")).toBeVisible()
  await expect(edit.getByRole("insertion").filter({ hasText: "calm head" })).toBeVisible()
  await edit.getByRole("button", { name: "Apply to the job" }).click()
  await expect(edit.getByText("Saved and live.")).toBeVisible()
  // The form takes the new text, so saving it doesn't put the old one back.
  await expect(description).toHaveValue(rewritten)

  // On Lynx's own page, at phone size: saving the long draft keeps the place in the chat.
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto("/recruiter/lynx")
  await page.getByRole("button", { name: "Your chats (1)" }).click()
  await page.getByRole("button", { name: /Two jobs/ }).click()
  const draft = page.getByRole("region", { name: "Job Lynx drafted: Clinic Nurse" })
  await expect(draft.getByText("Full-time · Mid level · Dubai, United Arab Emirates")).toBeVisible()
  await expect(draft.getByText("Lynx left out an age limit")).toBeVisible()
  await draft.getByRole("button", { name: "Save as a draft" }).click()
  await expect(draft.getByText("Saved as a draft")).toBeVisible()
  await expect(draft).toBeInViewport()
  await page.waitForTimeout(1500)
  await expect(draft).toBeInViewport()
  await draft.getByRole("link", { name: "Open the job" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Clinic Nurse" })).toBeVisible()
  await expect(page.getByText("A draft: only your company sees it.")).toBeVisible()
  await expect(page.getByLabel("Job description")).toHaveValue(
    "You'll look after patients in our Dubai clinic."
  )
})

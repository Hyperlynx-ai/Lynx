import { expect, test } from "@playwright/test"

import { onboardedCandidate, seedLynxChat, seedLynxFact, seedParsedCv } from "./helpers"

test("Ask Lynx: the panel sends a message, or says clearly Lynx couldn't answer", async ({
  page,
}) => {
  await onboardedCandidate(page, "Lena Lynx", "lynx-panel")

  const launcher = page.getByRole("button", { name: "Ask Lynx" })
  await launcher.click()
  const panel = page.getByRole("dialog")
  await expect(panel).toHaveAccessibleName("New chat")
  await expect(
    panel.getByRole("button", { name: "Which countries suit my profile?" })
  ).toBeVisible()

  const box = panel.getByRole("textbox", { name: "Message Lynx" })
  await expect(box).toBeFocused()
  const question = "Which countries hire data analysts who need a visa?"
  await box.fill(question)
  await box.press("Enter")

  // A reply (AI service running) or a clear message with the text back in
  // the box (CI has no AI service).
  const failed = panel.getByRole("alert").filter({ hasText: "Lynx couldn't answer" })
  const answered = page.getByRole("dialog", { name: question })
  await expect(failed.or(answered)).toBeVisible({ timeout: 90_000 })
  if (await failed.isVisible()) {
    await expect(box).toHaveValue(question)
  } else {
    await expect(panel.getByRole("log").getByText(question)).toBeVisible()
    await expect(panel.getByRole("log")).toHaveAttribute("aria-busy", "false", { timeout: 90_000 })
  }

  // Escape closes the panel and gives focus back to the button.
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toBeHidden()
  await expect(launcher).toBeFocused()
})

test("Lynx's page: open a saved chat, rename it, delete it", async ({ page }) => {
  const email = await onboardedCandidate(page, "Omar Pagetest", "lynx-page")
  await seedLynxChat(email, "Moving to Dubai", [
    "Is Dubai a good first move for a data analyst?",
    "It can be: **the UAE** sponsors work visas. See [Opportunities](/app/opportunities).",
  ])

  await page.goto("/app/lynx")
  await expect(page.getByRole("heading", { level: 1, name: "Lynx" })).toBeVisible()
  // The page is the chat, so there is no floating button here.
  await expect(page.getByRole("button", { name: "Ask Lynx" })).toHaveCount(0)

  // The newest chat opens, and its address names it.
  const row = page.getByRole("button", { name: /Moving to Dubai/ })
  await expect(row).toHaveAttribute("aria-current", "true")
  await expect(page).toHaveURL(/\/app\/lynx\?chat=[0-9a-f-]{36}$/)
  const log = page.getByRole("log")
  await expect(log.getByText("Is Dubai a good first move for a data analyst?")).toBeVisible()
  // Lynx's markdown: links to app pages work, bold is rendered.
  await expect(log.getByRole("link", { name: "Opportunities" })).toHaveAttribute(
    "href",
    "/app/opportunities"
  )
  await expect(log.getByText("the UAE", { exact: true })).toBeVisible()

  await page.getByRole("button", { name: "Rename" }).click()
  await page.getByLabel("Chat name").fill("Dubai plan")
  await page.getByRole("button", { name: "Save name" }).click()
  await expect(page.getByRole("heading", { level: 2, name: "Dubai plan" })).toBeVisible()
  await expect(page.getByRole("button", { name: /Dubai plan/ })).toBeVisible()

  // Deleting asks once more, naming the chat.
  await page.getByRole("button", { name: "Delete", exact: true }).click()
  await page.getByRole("button", { name: "Delete “Dubai plan”" }).click()
  await expect(page.getByText("No chats yet. Your first message starts one.")).toBeVisible()
  await expect(page).toHaveURL(/\/app\/lynx$/)
})

test("Lynx's cards: undo a saved fact, apply a CV edit, open a job", async ({ page }) => {
  const email = await onboardedCandidate(page, "Ines Cardtest", "lynx-cards")
  const cvId = await seedParsedCv(email)
  const factId = await seedLynxFact(email, "goal", "Wants to work in Dubai by 2027")
  const job = "0c9d2a6e-4f1b-4e7a-9c3d-1a2b3c4d5e01"
  await seedLynxChat(
    email,
    "My plans",
    ["I want to work in Dubai by 2027. Can you tidy my summary too?", "Noted, and here's a draft."],
    [
      {
        kind: "fact",
        factId,
        category: "goal",
        text: "Wants to work in Dubai by 2027",
        status: "saved",
      },
      {
        kind: "cv_edit",
        cvId,
        version: 1,
        section: "summary",
        instruction: "Tidy my summary",
        before: "Analyst who likes data.",
        after: "Data analyst who turns SQL into decisions.",
        explanation: "Leads with what you do.",
        warnings: [],
        status: "proposed",
      },
      {
        kind: "jobs",
        items: [
          {
            id: job,
            title: "Junior Data Analyst",
            company: "Example Co",
            place: "Dubai",
            reason: null,
          },
        ],
      },
    ]
  )

  await page.goto("/app/lynx")
  const fact = page.getByRole("region", { name: "Fact Lynx saved" })
  await expect(fact.getByText("Wants to work in Dubai by 2027")).toBeVisible()
  await fact.getByRole("button", { name: "Undo" }).click()
  await expect(fact.getByText("Lynx won't use this.")).toBeVisible()
  await expect(fact.getByRole("button", { name: "Undo" })).toHaveCount(0)

  const edit = page.getByRole("region", { name: "CV edit Lynx drafted: Summary" })
  // The word diff: added words are insertions, removed ones deletions.
  await expect(
    edit.getByRole("insertion").filter({ hasText: "turns SQL into decisions" })
  ).toBeVisible()
  await expect(edit.getByRole("deletion").filter({ hasText: "likes data" })).toBeVisible()
  await edit.getByRole("button", { name: "Apply to my CV" }).click()
  await expect(edit.getByText("Saved as version 2.")).toBeVisible()

  await expect(
    page.getByRole("region", { name: "Opportunities Lynx found" }).getByRole("link", {
      name: "Junior Data Analyst",
    })
  ).toHaveAttribute("href", `/app/opportunities/${job}`)

  // What was done stays done: after a reload, and on the profile.
  await page.reload()
  await expect(
    page.getByRole("region", { name: "Fact Lynx saved" }).getByText("Undone")
  ).toBeVisible()
  await expect(
    page.getByRole("region", { name: "CV edit Lynx drafted: Summary" }).getByText("Applied")
  ).toBeVisible()
  await page.goto("/app/profile")
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await expect(page.getByText("Wants to work in Dubai by 2027")).toHaveCount(0)
})

import { expect, test } from "@playwright/test"

import { onboardedCandidate, seedLynxChat } from "./helpers"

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

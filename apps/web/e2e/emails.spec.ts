import { expect, test } from "@playwright/test"

import {
  emailTurnOffPath,
  logIn,
  loginEmailLink,
  makeAdmin,
  onboardedCandidate,
  PASSWORD,
  recruiterWithCompany,
  signUp,
  testEmail,
} from "./helpers"

test.describe("emails", () => {
  test("a candidate turns emails off from an email, signed out, and sees it in Settings", async ({
    page,
    browser,
  }) => {
    const email = await onboardedCandidate(page, "Mina Mail", "mail")
    const link = await emailTurnOffPath(email, "job_invites")

    // The link works without signing in, and opening it changes nothing.
    const context = await browser.newContext()
    const inbox = await context.newPage()
    await inbox.goto(link)
    await expect(inbox).toHaveURL(/\/email-preferences\?token=/)
    const invitations = inbox.getByRole("switch", { name: "Invitations to apply" })
    await expect(invitations).toBeChecked()
    await inbox.getByRole("button", { name: "Turn off these emails" }).click()
    await expect(inbox.getByText("Invitations to apply: off")).toBeVisible()
    await expect(invitations).not.toBeChecked()

    await page.goto("/app/settings")
    await expect(page.getByRole("switch", { name: "Invitations to apply" })).not.toBeChecked()
    const updates = page.getByRole("switch", { name: "Application and interview updates" })
    await expect(updates).toBeChecked()

    // "Unsubscribe" in the mail app itself: one POST, no page.
    const oneClick = await inbox.request.post(
      await emailTurnOffPath(email, "application_updates"),
      { form: { "List-Unsubscribe": "One-Click" } }
    )
    expect(oneClick.ok()).toBe(true)
    await page.reload()
    await expect(updates).not.toBeChecked()
    await updates.click()
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible()
    await page.reload()
    await expect(updates).toBeChecked()

    // A link we didn't sign.
    await inbox.goto("/unsubscribe?token=not.a.link")
    await expect(inbox.getByText("That link doesn't work")).toBeVisible()
    await context.close()
  })

  test("a recruiter has only the switch for new applicants", async ({ page }) => {
    await recruiterWithCompany(page, "Remy Mail", "Mailworks")
    await page.goto("/recruiter/settings")
    await expect(page.getByRole("switch", { name: "New applicants" })).toBeChecked()
    await expect(page.getByRole("switch")).toHaveCount(1)
  })

  test("an admin sees how every email looks", async ({ page }) => {
    const staff = testEmail("mail-staff")
    await signUp(page, "/signup", { name: "Sam Staff", email: staff })
    await expect(page).toHaveURL(/\/app\/onboarding$/)
    await makeAdmin(staff)
    await logIn(page, "/login", staff, PASSWORD)
    await page.goto("/admin/emails")
    await expect(page.getByText("Emails aren't switched on here")).toBeVisible()
    await page.getByRole("link", { name: "Invitation to apply" }).click()
    await expect(page).toHaveURL(/preview=job_invite/)
    await expect(
      page
        .frameLocator("iframe[title='Preview: Invitation to apply']")
        .getByText("Turn off these emails")
    ).toBeVisible()
    await expect(page.getByRole("switch", { name: "Reviews waiting" })).toBeChecked()

    // The team's note goes into the next newsletter, and its preview. Other runs
    // may have left one: it belongs to the date, not to this account.
    const words = `Meet us in Kochi (${staff.split("@")[0]}).`
    await page.getByLabel("Your note").fill(words)
    await page.getByRole("button", { name: "Save note" }).click()
    await expect(page.getByText("Note saved.")).toBeVisible()
    await page.getByRole("link", { name: "Newsletter", exact: true }).click()
    await expect(
      page.frameLocator("iframe[title='Preview: Newsletter']").getByText(words)
    ).toBeVisible()
    await page.getByLabel("Your note").fill("")
    await page.getByRole("button", { name: "Save note" }).click()
    await expect(page.getByText("Note removed.")).toBeVisible()
  })

  test("a candidate resets their password from the email", async ({ page }) => {
    const email = testEmail("reset")
    await signUp(page, "/signup", { name: "Rae Set", email })
    await expect(page).toHaveURL(/\/app\/onboarding$/)
    await page.context().clearCookies()

    await page.goto("/forgot-password")
    await page.getByLabel("Email").fill(email)
    await page.getByRole("button", { name: "Send reset link" }).click()
    await expect(page.getByText("Check your email")).toBeVisible()

    await page.goto(await loginEmailLink(email))
    // Our own template leads to a button; Supabase's goes straight through.
    const go = page.getByRole("button", { name: "Continue", exact: true })
    const password = page.getByLabel("New password", { exact: true })
    await expect(go.or(password)).toBeVisible()
    if (await go.isVisible()) await go.click()
    await password.fill("AnotherPass2026")
    await page.getByLabel("Repeat the new password").fill("AnotherPass2026")
    await page.getByRole("button", { name: "Save and continue" }).click()
    await expect(page).toHaveURL(/\/app/)
  })
})

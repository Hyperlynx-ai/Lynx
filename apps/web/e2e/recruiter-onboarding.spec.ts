import { expect, test } from "@playwright/test"

import {
  logIn,
  logOut,
  makeAdmin,
  PASSWORD,
  recruiterWithCompany,
  signUp,
  testEmail,
} from "./helpers"

test.describe("recruiter onboarding", () => {
  test("a recruiter sets up a company and an admin approves it", async ({ page, browser }) => {
    const { domain, email } = await recruiterWithCompany(page, "Ada Lovelace", "Analytical Engines")
    await expect(page.getByText("Analytical Engines is waiting for approval")).toBeVisible()
    await page.goto("/recruiter/company")
    await expect(page.getByText("Pending review")).toBeVisible()
    await expect(page.getByLabel("Website")).toHaveValue(`https://${domain}`)

    // The Hyperlynx team approves it in the admin console.
    const staff = await browser.newPage()
    const staffEmail = testEmail("staff")
    await signUp(staff, "/signup", { name: "Sam Staff", email: staffEmail })
    await expect(staff).toHaveURL(/\/app\/onboarding$/)
    await makeAdmin(staffEmail)
    await logIn(staff, "/login", staffEmail, PASSWORD)
    await staff.goto("/admin/recruiters")
    const card = staff.getByRole("listitem").filter({ hasText: domain })
    await expect(card.getByText("Domain matches")).toBeVisible()
    await expect(card.getByText(email)).toBeVisible()
    await card.getByRole("button", { name: "Approve Analytical Engines" }).click()
    await expect(staff.getByRole("listitem").filter({ hasText: domain })).toHaveCount(0)
    await staff.goto("/admin/recruiters?status=approved")
    await expect(staff.getByRole("listitem").filter({ hasText: domain })).toBeVisible()
    await staff.close()

    await page.goto("/recruiter")
    await expect(page.getByText("Approved and affiliated with Hyperlynx")).toBeVisible()
    await expect(page.getByText("is waiting for approval")).toHaveCount(0)
  })

  test("a colleague joins with an invite link", async ({ page, browser }) => {
    const { domain } = await recruiterWithCompany(page, "Grace Hopper", "Compilers Inc")
    await page.goto("/recruiter/company")
    await page.getByLabel("Colleague's work email").fill(`someone@other-${domain}`)
    await page.getByRole("button", { name: "Create invite link" }).click()
    await expect(page.getByText(`Invite colleagues with an @${domain} email.`)).toBeVisible()

    const colleague = testEmail("bo", domain)
    await page.getByLabel("Colleague's work email").fill(colleague)
    await page.getByRole("button", { name: "Create invite link" }).click()
    const link = await page
      .locator("code")
      .filter({ hasText: "/recruiter/join?token=" })
      .innerText()
    await expect(page.getByText("Open invites")).toBeVisible()

    // Without the link, a colleague is told to ask for one.
    const other = await browser.newPage()
    await signUp(other, "/recruiters/signup", {
      name: "Eve Early",
      email: testEmail("eve", domain),
    })
    await expect(other).toHaveURL(/\/recruiter\/onboarding$/)
    await expect(other.getByText("Compilers Inc is already on Hyperlynx")).toBeVisible()
    await other.close()

    // With it: log-in page, then sign up, then straight back to the invite.
    const bo = await browser.newPage()
    await bo.goto(link)
    await expect(bo).toHaveURL(/\/recruiters\/login\?next=/)
    await bo.getByRole("main").getByRole("link", { name: "Create an account" }).click()
    await bo.getByLabel("Full name").fill("Bo Diaz")
    await bo.getByLabel("Work email").fill(colleague)
    await bo.getByLabel("Password").fill(PASSWORD)
    await bo.getByRole("button", { name: "Create account" }).click()
    await expect(bo).toHaveURL(/\/recruiter\/join\?token=/)
    await bo.getByRole("button", { name: "Join Compilers Inc" }).click()
    await expect(bo).toHaveURL(/\/recruiter$/)
    await expect(bo.getByText("Hiring for Compilers Inc on Hyperlynx.")).toBeVisible()
    await bo.goto("/recruiter/company")
    await expect(bo.getByText("2 recruiters at Compilers Inc.")).toBeVisible()
    await logOut(bo)
    await bo.close()

    await page.reload()
    await expect(page.getByText("Bo Diaz")).toBeVisible()
    await expect(page.getByText("Open invites")).toHaveCount(0)
  })
})

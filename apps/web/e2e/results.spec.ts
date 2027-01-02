import { expect, test } from "@playwright/test"

import {
  logIn,
  makeAdmin,
  onboardedCandidate,
  seedCustomer,
  seedResults,
  signUp,
  testEmail,
} from "./helpers"

const LONG = "Senior Accountant, Accounts Payable and Receivable (Trading and Distribution)"

test.describe("the results of the Core Program", () => {
  test("the team reads a draft and asks for a new one; the customer can't see it", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000)
    const name = `Asha Results ${Date.now()}`
    const email = await onboardedCandidate(page, name, "results")
    const place = await seedCustomer(email, name)
    await seedResults(place, [LONG, "Payables Lead", "Financial Analyst"])

    const context = await browser.newContext()
    const staff = await context.newPage()
    const admin = testEmail("results-admin")
    await signUp(staff, "/signup", { name: "Ada Admin", email: admin })
    await expect(staff).toHaveURL(/\/app\/onboarding$/)
    await makeAdmin(admin)
    await logIn(staff, "/login", admin)
    await expect(staff).not.toHaveURL(/\/login$/)

    // Where the five stand.
    await staff.goto(`/admin/customers/${place}`)
    const results = staff.getByRole("region", { name: "Results" })
    const row = (title: string) => results.getByRole("listitem").filter({ hasText: title })
    await expect(results.getByRole("listitem")).toHaveCount(5)
    await expect(row(LONG)).toContainText("1 point to check")
    await expect(row("Payables Lead")).toContainText("Nothing open")
    await expect(row("Financial Analyst")).toContainText("Written tonight")
    await expect(row("LinkedIn document")).toContainText("Nothing open")
    await expect(row("90-day roadmap")).toContainText("Written tonight")

    // What to check comes first, then the CV, then the customer's own words.
    await results.getByRole("link", { name: `CV for ${LONG}` }).click()
    await expect(staff.getByRole("heading", { name: `CV for ${LONG}` })).toBeVisible()
    await expect(staff.getByText("No line says so; they told us")).toBeVisible()
    const missing = staff.getByRole("region", { name: "Asked for, but not shown" })
    await expect(missing).toContainText("Oracle NetSuite")
    await staff.getByText("Where each sentence comes from").click()
    await expect(staff.getByText("Job 1: Accountant, Sample Traders, Pune")).toBeVisible()

    await staff.getByRole("button", { name: "Write a new draft" }).click()
    await staff.getByRole("button", { name: "Write it again" }).click()
    await expect(staff.getByText("A new draft is written tonight")).toBeVisible()
    await expect(staff.getByRole("button", { name: "Write a new draft" })).toHaveCount(0)
    await staff.getByRole("link", { name: `← ${name}` }).click()
    await expect(row(LONG)).toContainText("New draft tonight")

    // The other documents.
    await results.getByRole("link", { name: "LinkedIn document" }).click()
    await expect(staff.getByText("I look after supplier payments")).toBeVisible()
    await expect(staff.getByText("Change the start from Sep 2022 to Mar 2022.")).toBeVisible()
    await staff.goto(`/admin/customers/${place}/results/roadmap`)
    await expect(staff.getByText("Lynx writes at night")).toBeVisible()

    // The customer's own pages say nothing about drafts.
    await page.goto(`/admin/customers/${place}/results/cv-1`)
    await expect(page.getByText("Oracle NetSuite")).toHaveCount(0)
    await page.goto("/app/program")
    await expect(page.getByText("Your results are ready on")).toBeVisible()
    await expect(page.getByText(/draft/i)).toHaveCount(0)
    await context.close()
  })
})

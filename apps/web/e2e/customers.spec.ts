import { expect, test } from "@playwright/test"

import { logIn, makeAdmin, onboardedCandidate, PASSWORD, signUp, testEmail } from "./helpers"

/** The website doesn't count visits of robots, and this browser says it is one. */
const PHONE =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"

async function admin(page: import("@playwright/test").Page, label: string) {
  const email = testEmail(label)
  await signUp(page, "/signup", { name: "Ada Admin", email })
  await expect(page).toHaveURL(/\/app\/onboarding$/)
  await makeAdmin(email)
  await logIn(page, "/login", email)
  await expect(page).not.toHaveURL(/\/login$/)
}

test.describe("customers", () => {
  test("a partner's file becomes customers, and a personal link opens the place", async ({
    page,
    browser,
  }) => {
    const stamp = Date.now()
    const partner = `Sample Partner ${stamp}`
    const asha = `asha-${stamp}@example.test`
    await admin(page, "customers-admin")

    // The partner.
    await page.goto("/admin/customers/sources")
    await page.getByLabel("Name", { exact: true }).fill(partner)
    await page.getByRole("button", { name: "Add partner" }).click()
    await expect(page.getByText(`${partner} was added.`)).toBeVisible()

    // Its file, with a second payment of the same person and a row without an address.
    await page.goto("/admin/customers/lists")
    await page.getByLabel("Partner", { exact: true }).selectOption({ label: partner })
    // Without a service account, an admin is told what an open sheet means.
    await expect(page.getByText("Only sheets that open for anyone with the link")).toBeVisible()
    await page.getByLabel("The list is").selectOption("upload")
    await page.getByLabel("File", { exact: true }).setInputFiles({
      name: "customers.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        [
          "Timestamp,Payment ID,Email,Contact,Customer Name,Domain",
          `2026-12-31 18:05:00,pay_${stamp}a,${asha},919876543210,Asha Rao,example.test`,
          `2026-12-31 18:09:00,pay_${stamp}b,ben-${stamp}@example.test,98765 43211,"Roy, Ben",example.test`,
          `2026-12-31 18:10:00,pay_${stamp}c,${asha},919876543210,Asha Rao,example.test`,
          `2026-12-31 18:12:00,pay_${stamp}d,,919876543212,Nora Noaddress,example.test`,
        ].join("\n")
      ),
    })
    // The columns are recognised, and each shows its first value.
    await expect(page.getByLabel("Payment number")).toHaveValue("Payment ID")
    await expect(page.getByLabel("Phone", { exact: true })).toHaveValue("Contact")
    await expect(page.getByText(asha)).toBeVisible()
    await page.getByRole("button", { name: "Check the list" }).click()
    await expect(page.getByText(`2 customers from ${partner}`)).toBeVisible()
    const add = page.getByRole("button", { name: "Add 2 customers" })
    await expect(add).toBeDisabled()
    await page.getByText("Everyone in this list has paid for the Core Program: Dubai").click()
    await add.click()
    await expect(page.getByText("2 customers added to the Core Program: Dubai.")).toBeVisible()

    // The two other rows wait for somebody to look at them.
    const nora = page.getByRole("row").filter({ hasText: "Nora Noaddress" })
    await expect(nora).toContainText("No email address")
    await expect(page.getByRole("row").filter({ hasText: `pay_${stamp}c` })).toContainText(
      `Same person or payment as ${asha}`
    )
    await nora.getByRole("button", { name: "Hide line 5" }).click()
    await expect(nora).toHaveCount(0)

    // Asha's link, copied.
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
    await page.goto(`/admin/customers?q=asha-${stamp}`)
    const row = page.getByRole("row").filter({ hasText: asha })
    await expect(row).toContainText("No link yet")
    await row.getByRole("button", { name: "Copy Asha Rao's link" }).click()
    await expect(row).toContainText("Link copied")
    const link = await page.evaluate(() => navigator.clipboard.readText())
    expect(link).toContain("/join/")

    // She makes an account with another address, and the place is hers.
    const context = await browser.newContext()
    const customer = await context.newPage()
    await customer.goto(new URL(link).pathname)
    await expect(customer.getByRole("heading", { name: "Welcome, Asha" })).toBeVisible()
    const other = testEmail("asha-other")
    await customer.getByLabel("Full name").fill("Asha Rao")
    await customer.getByLabel("Email", { exact: true }).fill(other)
    await customer.getByLabel("Password").fill(PASSWORD)
    await customer.getByRole("button", { name: "Create account" }).click()
    await expect(customer).toHaveURL(/\/join\//)
    await expect(customer.getByText(other)).toBeVisible()
    await customer.getByRole("button", { name: "Open my place" }).click()
    await expect(customer).toHaveURL(/\/app\/onboarding$/)
    await customer.goto(new URL(link).pathname)
    await expect(
      customer.getByText("This account has its place in the Core Program: Dubai.")
    ).toBeVisible()
    await context.close()

    await page.reload()
    await expect(row).toContainText("Joined")
    await expect(row.getByRole("button", { name: /Copy/ })).toHaveCount(0)

    // Nobody else can use the link.
    const stranger = await browser.newContext()
    const second = await stranger.newPage()
    await second.goto(new URL(link).pathname)
    await expect(second.getByText("This link was already used.")).toBeVisible()
    await second.goto("/join/not-a-link")
    await expect(second.getByText("This link doesn't work.")).toBeVisible()
    await stranger.close()
  })

  test("a channel's short link is counted and kept with the account", async ({ page, browser }) => {
    const stamp = Date.now()
    await admin(page, "sources-admin")
    await page.goto("/admin/customers/sources")
    await page.getByLabel("Kind").selectOption("channel")
    await page.getByLabel("Name", { exact: true }).fill(`Alumni ${stamp}`)
    await expect(page.getByLabel("Short link")).toHaveValue(`alumni-${stamp}`)
    await page.getByRole("button", { name: "Add channel" }).click()
    const row = page.getByRole("row").filter({ hasText: `alumni-${stamp}` })
    await expect(row.getByRole("cell").nth(1)).toHaveText("0")

    const context = await browser.newContext({ userAgent: PHONE })
    const visitor = await context.newPage()
    await visitor.goto(`/go/alumni-${stamp}`)
    await expect(visitor).toHaveURL(/\/$/)
    await onboardedCandidate(visitor, "Vera Visitor", "visitor")
    await context.close()

    await page.reload()
    await expect(row.getByRole("cell").nth(1)).toHaveText("1")
    await expect(row.getByRole("cell").nth(2)).toHaveText("1")
  })
})

import { expect, test } from "@playwright/test"

import { expectAlert, logIn, logOut, signUp, testEmail } from "./helpers"

test.describe("recruiter accounts", () => {
  test("personal email addresses are refused", async ({ page }) => {
    await signUp(page, "/recruiters/signup", {
      name: "Personal Mail",
      email: testEmail("recruiter", "gmail.com"),
    })
    await expectAlert(page, "need a work email")
    await expect(page).toHaveURL(/\/recruiters\/signup$/)
  })

  test("work email sign-up lands in the recruiter workspace", async ({ page }) => {
    await signUp(page, "/recruiters/signup", {
      name: "Rita Recruiter",
      email: testEmail("recruiter", "acme-recruiting.example"),
    })
    // New recruiters start by setting up their company (4.1).
    await expect(page).toHaveURL(/\/recruiter\/onboarding$/)
    await expect(page.getByRole("heading", { name: "Set up your company" })).toBeVisible()
  })

  test("one role per account: wrong login page and wrong area", async ({ page }) => {
    const email = testEmail("recruiter", "acme-recruiting.example")
    await signUp(page, "/recruiters/signup", { name: "Rob Recruiter", email })
    await expect(page).toHaveURL(/\/recruiter\/onboarding$/)

    // A recruiter opening the candidate area is sent back to their own.
    await page.goto("/app")
    await expect(page).toHaveURL(/\/recruiter(\/onboarding)?$/)

    await logOut(page)

    // A recruiter using the candidate login page is moved to the recruiter login.
    await logIn(page, "/login", email)
    await expect(page).toHaveURL(/\/recruiters\/login\?error=wrong-area&account=recruiter$/)
    await expect(page.getByRole("status").first()).toContainText("recruiter account")
  })
})

test.describe("Google sign-up from a recruiter page", () => {
  // Google can't run in tests. A new Google account starts as a candidate
  // account; /auth/callback then sends it to /auth/continue with claim=1. These
  // tests start from that step with a brand-new email account instead.
  test("a brand-new account with a work email becomes a recruiter account", async ({ page }) => {
    await signUp(page, "/signup", {
      name: "Gia Google",
      email: testEmail("google-recruiter", `claim-${Date.now()}.example`),
    })
    await expect(page).toHaveURL(/\/app\/onboarding$/)
    await page.goto("/auth/continue?expect=recruiter&claim=1")
    await expect(page).toHaveURL(/\/recruiter\/onboarding$/)
    await expect(page.getByRole("heading", { name: "Set up your company" })).toBeVisible()
  })

  test("a brand-new account with a personal email is undone", async ({ page }) => {
    const email = testEmail("google-gmail", "gmail.com")
    await signUp(page, "/signup", { name: "Pat Personal", email })
    await expect(page).toHaveURL(/\/app\/onboarding$/)
    await page.goto("/auth/continue?expect=recruiter&claim=1")
    await expect(page).toHaveURL(/\/recruiters\/signup\?error=work-email$/)
    // The account was removed, so the address can sign up again.
    await logIn(page, "/login", email)
    await expect(page).toHaveURL(/\/login/)
  })
})

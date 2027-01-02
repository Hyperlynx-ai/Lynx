import { expect, test } from "@playwright/test"

import {
  logIn,
  makeAdmin,
  onboardedCandidate,
  seedCustomer,
  seedIntakeReading,
  seedParsedCv,
  signUp,
  testEmail,
} from "./helpers"

const POSTING =
  "We are hiring an accountant in Dubai. You close the books every month, file UAE VAT returns, pay suppliers and prepare reports for the finance manager. You have three years of experience, know SAP or a similar system, and write clear English."

test.describe("the Core Program's form", () => {
  test("only customers see the programme", async ({ page }) => {
    await onboardedCandidate(page, "Nia Nonmember", "no-programme")
    await expect(page.getByRole("link", { name: "Core Program", exact: true })).toHaveCount(0)
    await page.goto("/app/program")
    await expect(page).toHaveURL(/\/app$/)
  })

  test("a customer fills it in and sends it, and the team asks back", async ({ page, browser }) => {
    test.setTimeout(150_000)
    const name = `Asha Rao ${Date.now()}`
    const email = await onboardedCandidate(page, name, "program")
    const place = await seedCustomer(email, name)
    await seedParsedCv(email)

    // The choices: only the first is needed.
    await page.goto("/app")
    await page.getByRole("link", { name: "Core Program", exact: true }).click()
    await expect(page.getByRole("heading", { name: "Core Program: Dubai" })).toBeVisible()
    const start = page.getByRole("button", { name: "Start the form" })
    await expect(start).toBeDisabled()
    await page.getByText("Prepare my results from my answers and documents").click()
    await start.click()
    await expect(page).toHaveURL(/\/app\/program\/form/)

    // The CV of the account is there; a PDF needs Lynx, which this stack doesn't have.
    await expect(page.getByText("Sample CV.pdf")).toBeVisible()
    await page.getByLabel("LinkedIn profile as a PDF", { exact: true }).setInputFiles({
      ...{ name: "me.txt", mimeType: "text/plain", buffer: Buffer.from("x") },
    })
    await expect(page.getByText("Upload the PDF that LinkedIn makes")).toBeVisible()
    await page.getByRole("button", { name: "Your experience" }).click()
    await expect(page.getByText("Add your CV and your LinkedIn profile first.")).toBeVisible()
    await seedIntakeReading(place)
    await page.goto("/app/program/form")
    await expect(page.getByText("Profile.pdf")).toBeVisible()

    // About you: saved while typing, and the number has to have its country code.
    await page.getByRole("button", { name: "Continue" }).click()
    await expect(page.getByLabel("Name as in your passport")).toHaveValue(name)
    await page.getByLabel("Nationality").fill("Indian")
    const phone = page.getByLabel("WhatsApp number")
    await expect(phone).toHaveValue("+919000000001")
    await phone.fill("90000 00001")
    await phone.blur()
    await expect(page.getByText("with its country code, like +971")).toBeVisible()
    await phone.fill("+91 90000 00001")
    await page.getByLabel("City and country you live in").fill("Pune, India")
    await page.getByLabel("Address of your LinkedIn profile").fill("linkedin.com/in/asha-example")
    await page.getByLabel("Visa status in the UAE").selectOption("none")
    await page.getByLabel("Years of work experience").fill("4.5")
    await page.getByLabel("Notice period in days").fill("30")
    await page.getByLabel("Hours a week for your job search").selectOption("3_to_5")
    await expect(page.getByText("Saved", { exact: true })).toBeVisible()
    await page.reload()
    await expect(page.getByLabel("Nationality")).toHaveValue("Indian")
    await expect(page.getByLabel("Years of work experience")).toHaveValue("4.5")

    // Going away and back keeps what was typed last.
    await page.getByLabel("Nationality").fill("Nepali")
    await expect(page.getByText("Saved", { exact: true })).toBeVisible()
    await page.getByRole("link", { name: "Home", exact: true }).click()
    await expect(page.getByRole("heading", { name: /^Welcome/ })).toBeVisible()
    await page.goBack()
    await expect(page.getByLabel("Nationality")).toHaveValue("Nepali")

    // What is missing leads to its field.
    await page.getByRole("button", { name: "Check and send" }).click()
    await expect(page.getByRole("button", { name: "Send the form" })).toBeDisabled()
    await page.getByRole("button", { name: "The title of job 2" }).click()
    await expect(page.getByLabel("Job title").nth(1)).toBeFocused()
    for (const i of [0, 1, 2]) {
      await page
        .getByLabel("Job title")
        .nth(i)
        .fill(`Accountant ${i + 1}`)
      await page.getByLabel("Text of the job posting").nth(i).fill(POSTING)
    }
    await page.getByLabel("My first choice").nth(1).check()
    await page.getByLabel("Pay you're aiming for").fill("AED 12,000 a month")
    await page.getByLabel("When you want to start").selectOption("3_months")

    // What Lynx read, completed by the customer.
    await page.getByRole("button", { name: "Continue" }).click()
    await expect(page.getByLabel("What you were responsible for")).toHaveValue(
      "I looked after supplier payments"
    )
    await page.getByLabel("Your best result").fill("Late payments fell from 30% to 5%")
    await page.getByRole("button", { name: "Continue" }).click()
    await expect(page.getByLabel("Have you filed VAT returns in the UAE?")).toBeVisible()
    await page.getByText("This doesn't apply to me").click()
    await page.getByRole("button", { name: "Continue" }).click()
    await expect(page.getByText("Everything is here")).toBeVisible()
    await page.getByRole("button", { name: "Send the form" }).click()

    // The clock runs.
    await expect(page).toHaveURL(/\/app\/program$/)
    await expect(page.getByText("Your results are ready on")).toBeVisible()
    await page.getByText("What you sent us").click()
    await expect(page.getByText("Late payments fell from 30% to 5%")).toBeVisible()
    await page.goto("/app/program/form")
    await expect(page).toHaveURL(/\/app\/program$/)

    // The team reads it and asks.
    const context = await browser.newContext()
    const staff = await context.newPage()
    const admin = testEmail("program-admin")
    await signUp(staff, "/signup", { name: "Ada Admin", email: admin })
    await expect(staff).toHaveURL(/\/app\/onboarding$/)
    await makeAdmin(admin)
    await logIn(staff, "/login", admin)
    await expect(staff).not.toHaveURL(/\/login$/)
    await staff.goto(`/admin/customers?q=${encodeURIComponent(name)}`)
    const row = staff.getByRole("row").filter({ hasText: name })
    await expect(row).toContainText("In progress")
    await row.getByRole("link", { name }).click()
    await expect(staff.getByText("Nepali")).toBeVisible()
    await staff.getByLabel("New question").fill("Which year did you finish your degree?")
    await staff.getByRole("button", { name: "Ask the customer" }).click()
    await expect(staff.getByText("Waiting for an answer")).toBeVisible()

    // The customer answers, and the clock goes on.
    await page.goto("/app/notifications")
    await page.getByRole("link", { name: /Our team has a question for you/ }).click()
    await expect(page.getByText("Your results, if you answer today")).toBeVisible()
    await page.getByLabel("Which year did you finish your degree?").fill("In 2022")
    await page.getByRole("button", { name: "Send your answer" }).click()
    await expect(page.getByText("Your results are ready on")).toBeVisible()
    await staff.reload()
    await expect(staff.getByText("In 2022")).toBeVisible()

    // Given back, the form is open again with everything in it.
    await staff.getByRole("button", { name: "Give the form back" }).click()
    await staff.getByRole("button", { name: "Give it back" }).click()
    await expect(staff.getByText("Still being filled in")).toBeVisible()
    await page.goto("/app/program")
    await page.getByRole("link", { name: "Continue the form" }).click()
    await expect(page.getByText("Everything is here")).toBeVisible()
    await page.getByRole("button", { name: "Send the form" }).click()
    await expect(page.getByText("Your results are ready on")).toBeVisible()
    await context.close()
  })
})

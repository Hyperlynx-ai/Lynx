import { describe, expect, it } from "vitest"

import { renderEmail, SAMPLES, TEMPLATE_NAMES } from "./index.js"

const context = { webUrl: "https://hyperlynx.test/", firstName: "Nia" }

describe("emails", () => {
  it.each(TEMPLATE_NAMES)(
    "%s renders with a subject, one title and absolute links",
    async (name) => {
      const { subject, html, text } = await renderEmail(name, SAMPLES[name], context)
      expect(subject.length).toBeGreaterThan(5)
      expect(subject).not.toMatch(/[!\n]/)
      expect(html.match(/<h1/g)).toHaveLength(1)
      const links = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!)
      expect(links.length).toBeGreaterThan(1)
      for (const link of links) expect(link).toMatch(/^https:\/\//)
      // No double slashes from a web address with a trailing one.
      for (const link of links) expect(link.slice(8)).not.toContain("//")
      expect(text).toContain("Hi Nia,")
      expect(text).not.toMatch(/undefined|null|\[object/)
    }
  )

  it("says what the bell says and links to the same page", async () => {
    const email = await renderEmail("application_status", SAMPLES.application_status, context)
    expect(email.subject).toBe("You're shortlisted for Staff Nurse, ICU")
    expect(email.text).toContain("Gulf Care Hospital shortlisted your application.")
    expect(email.html).toContain('href="https://hyperlynx.test/app/applications"')
  })

  it("treats what people typed as text, in one line", async () => {
    const { subject, html } = await renderEmail(
      "job_invite",
      { title: 'A <b onload="x">job</b>\r\nBcc: me@x.test', href: "/app/opportunities/1" },
      context
    )
    expect(subject).toBe('A <b onload="x">job</b> Bcc: me@x.test')
    expect(html).not.toContain("<b onload")
    expect(html).toContain("&lt;b onload")
  })

  it("shows the turn-off link and the postal address only when there is one", async () => {
    const without = await renderEmail("company_approved", SAMPLES.company_approved, context)
    expect(without.text).not.toContain("Turn off")
    const withBoth = await renderEmail("job_invite", SAMPLES.job_invite, {
      ...context,
      turnOffUrl: "https://hyperlynx.test/unsubscribe?token=abc",
      postalAddress: "1 Sample Street,\nSampletown",
    })
    expect(withBoth.html).toContain('href="https://hyperlynx.test/unsubscribe?token=abc"')
    expect(withBoth.text).toContain("Hyperlynx, 1 Sample Street, Sampletown.")
  })

  it("counts people, never names them", async () => {
    const one = await renderEmail(
      "applicant_digest",
      { jobs: [{ id: "j1", title: "Data Analyst", count: 1 }] },
      context
    )
    expect(one.subject).toBe("1 new applicant for Data Analyst")
    const more = await renderEmail("applicant_digest", SAMPLES.applicant_digest, context)
    expect(more.subject).toBe("5 new applicants for your jobs")
    expect(more.html).toContain(
      'href="https://hyperlynx.test/recruiter/jobs/00000000-0000-4000-8000-000000000001/applicants"'
    )
    const admin = await renderEmail("review_digest", { companies: 1, interviews: 0 }, context)
    expect(admin.subject).toBe("1 review is waiting")
    expect(admin.text).not.toContain("Interviews to review")
  })

  it("lists the jobs of an alert with who, where and why", async () => {
    const alert = await renderEmail("job_alert", SAMPLES.job_alert, context)
    expect(alert.subject).toBe("Staff Nurse, ICU and 2 more new jobs for you")
    expect(alert.text).toContain(
      "Gulf Care Hospital · Dubai, United Arab Emirates · Affiliated with Hyperlynx"
    )
    expect(alert.text).toContain("Medline Sample · Remote")
    expect(alert.html.match(/>See the job</g)).toHaveLength(3)
    const bare = await renderEmail("job_alert", { jobs: [{ id: "j1", title: "Cook" }] }, context)
    expect(bare.subject).toBe("A new job for you: Cook")
    expect(bare.text).not.toMatch(/undefined|·/)
  })

  it("puts jobs, one tip and the team's note in a newsletter", async () => {
    const note = "We are at the Kochi job fair on Friday.\n\nCome and say hello."
    const issue = await renderEmail("newsletter", { ...SAMPLES.newsletter, note }, context)
    expect(issue.subject).toBe("2 new jobs and a CV tip for you")
    expect(issue.html).toContain('href="https://hyperlynx.test/app/cv"')
    expect(issue.html.match(/>See the job</g)).toHaveLength(2)
    expect(issue.text).toContain("Come and say hello.")

    const quiet = await renderEmail(
      "newsletter",
      { ...SAMPLES.newsletter, jobs: [], tip: { about: "interview", title: "T", text: "x" } },
      context
    )
    expect(quiet.subject).toBe("An interview tip for you")
    expect(quiet.text).not.toMatch(/New jobs for you|From the Hyperlynx team/i)
    expect(quiet.html).toContain('href="https://hyperlynx.test/app/interviews"')
  })

  it("greets nobody when the name is missing", async () => {
    const { text } = await renderEmail("test", {}, { webUrl: context.webUrl, firstName: "  " })
    expect(text).not.toContain("Hi ")
  })
})

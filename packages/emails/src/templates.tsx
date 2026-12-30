/**
 * What each email says. The words follow the design skill's copy rules:
 * say what happened, name the thing, one action. `data` comes from the email
 * queue (public.emails.data); people's names are used only to greet them.
 */
import type { ReactNode } from "react"

import { ButtonLink, ItemList, Paragraph, SectionTitle } from "./ui.js"

/** What an in-app notification says (public.notifications). */
export type NotificationData = { title: string; body?: string; href: string }

/** A job as the queue stores it (public.jobs_to_email). */
export type EmailedJob = {
  id: string
  title: string
  company?: string
  city?: string
  /** ISO country code. */
  country?: string
  location?: string
  remote?: boolean
  /** Posted on Hyperlynx by an approved company. */
  affiliated?: boolean
  /** Why it fits, in Lynx's words. */
  reason?: string
}

/** One candidate's issue: the words are Lynx's (services/ai, newsletter.py). */
export type Newsletter = {
  /** The Tuesday it is for, YYYY-MM-DD. */
  issue: string
  intro: string
  jobs: EmailedJob[]
  tip: { about: "cv" | "interview"; title: string; text: string }
  /** The team's words, added when it is sent. */
  note?: string | null
}

export type EmailData = {
  application_status: NotificationData
  interview_reviewed: NotificationData
  job_invite: NotificationData
  company_approved: NotificationData
  company_rejected: NotificationData
  colleague_invite: { companyName: string; inviterName: string | null; url: string }
  applicant_digest: { jobs: { id: string; title: string; count: number }[] }
  review_digest: { companies: number; interviews: number }
  job_alert: { jobs: EmailedJob[] }
  newsletter: Newsletter
  test: Record<string, never>
}

export type TemplateName = keyof EmailData

export type Content = {
  subject: string
  heading: string
  preview: string
  body: ReactNode
  /** Why this person gets it, in one sentence. */
  reason: string
}

export type Links = { to: (path: string) => string }

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** A notification's words with one button: the bell and the inbox say the same. */
const fromNotification =
  (action: string, reason: string, extra?: string) =>
  (data: NotificationData, { to }: Links): Content => ({
    subject: data.title,
    heading: data.title,
    preview: data.body ?? extra ?? action,
    body: (
      <>
        {data.body ? <Paragraph>{data.body}</Paragraph> : null}
        {extra ? <Paragraph>{extra}</Paragraph> : null}
        <ButtonLink href={to(data.href)}>{action}</ButtonLink>
      </>
    ),
    reason,
  })

const countryNames = new Intl.DisplayNames(["en"], { type: "region" })

/** Company and place on one line, as on the job's card: "Acme · Dubai, United Arab Emirates". */
function whoAndWhere(job: EmailedJob): string {
  const country = job.country ? countryNames.of(job.country) : null
  const where = [job.city, country].filter(Boolean).join(", ") || job.location
  return [
    job.company,
    job.remote ? "Remote" : null,
    where,
    job.affiliated ? "Affiliated with Hyperlynx" : null,
  ]
    .filter(Boolean)
    .join(" · ")
}

const jobRows = (jobs: EmailedJob[], { to }: Links) =>
  jobs.map((job) => ({
    title: job.title,
    detail: whoAndWhere(job),
    note: job.reason,
    href: to(`/app/opportunities/${job.id}`),
    action: "See the job",
  }))

const tipRow = (tip: Newsletter["tip"]) => ({ title: tip.title, detail: "", note: tip.text })

type Templates = { [K in TemplateName]: (data: EmailData[K], links: Links) => Content }

export const TEMPLATES: Templates = {
  application_status: fromNotification(
    "See your applications",
    "You get this because you applied for this job on Hyperlynx."
  ),

  interview_reviewed: fromNotification(
    "Open the interview",
    "You get this because you took an interview with Lynx."
  ),

  job_invite: fromNotification(
    "Read the job",
    "You get this because you let approved recruiters find your profile."
  ),

  company_approved: fromNotification(
    "Open Hyperlynx",
    "You get this because you set up this company on Hyperlynx.",
    "You can now publish jobs, see who applies and search candidates."
  ),

  company_rejected: (data, { to }) => ({
    subject: data.title,
    heading: data.title,
    preview: "Change your company's details to send it for review again.",
    body: (
      <>
        {data.body ? <Paragraph>Our team wrote: {data.body}</Paragraph> : null}
        <Paragraph>Change your company&apos;s details to send it for review again.</Paragraph>
        <ButtonLink href={to("/recruiter/company")}>Change the details</ButtonLink>
      </>
    ),
    reason: "You get this because you set up this company on Hyperlynx.",
  }),

  colleague_invite: (data) => {
    const who = data.inviterName
      ? `${data.inviterName} from ${data.companyName}`
      : `A colleague at ${data.companyName}`
    return {
      subject: `Join ${data.companyName} on Hyperlynx`,
      heading: `Join ${data.companyName} on Hyperlynx`,
      preview: `${who} invites you.`,
      body: (
        <>
          <Paragraph>
            {who} invites you to Hyperlynx, where your company posts jobs and finds candidates.
          </Paragraph>
          <ButtonLink href={data.url}>Join your company</ButtonLink>
          <Paragraph>The link works once, for this address, for 14 days.</Paragraph>
        </>
      ),
      reason:
        "You get this because a colleague entered your address. If you don't know them, ignore this email and nothing happens.",
    }
  },

  applicant_digest: ({ jobs }, { to }) => {
    const total = jobs.reduce((sum, job) => sum + job.count, 0)
    const people = plural(total, "new applicant", "new applicants")
    return {
      subject: jobs.length === 1 ? `${people} for ${jobs[0]!.title}` : `${people} for your jobs`,
      heading: people,
      preview: jobs.map((job) => `${job.title}: ${job.count}`).join(", "),
      body: (
        <ItemList
          items={jobs.map((job) => ({
            title: job.title,
            detail: plural(job.count, "new applicant", "new applicants"),
            href: to(`/recruiter/jobs/${job.id}/applicants`),
            action: "See the applicants",
          }))}
        />
      ),
      reason: "You get this once a day, when people applied for your company's jobs.",
    }
  },

  review_digest: ({ companies, interviews }, { to }) => {
    const items = [
      ...(companies
        ? [
            {
              title: "Companies to approve",
              detail: plural(companies, "company waits", "companies wait"),
              href: to("/admin/recruiters"),
              action: "Review companies",
            },
          ]
        : []),
      ...(interviews
        ? [
            {
              title: "Interviews to review",
              detail: plural(interviews, "interview waits", "interviews wait"),
              href: to("/admin/interviews"),
              action: "Review interviews",
            },
          ]
        : []),
    ]
    const subject = plural(companies + interviews, "review is waiting", "reviews are waiting")
    return {
      subject,
      heading: subject,
      preview: items.map((item) => item.detail).join(", "),
      body: <ItemList items={items} />,
      reason: "You get this once a day while something waits, because you are a Hyperlynx admin.",
    }
  },

  job_alert: ({ jobs }, links) => {
    const [best] = jobs
    const others = jobs.length - 1
    return {
      subject: others
        ? `${best!.title} and ${plural(others, "more new job", "more new jobs")} for you`
        : `A new job for you: ${best!.title}`,
      heading: plural(jobs.length, "new job fits your profile", "new jobs fit your profile"),
      preview: whoAndWhere(best!) || "Ranked for you by Lynx.",
      body: <ItemList items={jobRows(jobs, links)} />,
      reason:
        "You get this because you asked for job alerts: at most every 2 days, and only when something new fits.",
    }
  },

  newsletter: ({ intro, jobs, tip, note }, links) => {
    const aTip = tip.about === "cv" ? "a CV tip" : "an interview tip"
    const title = jobs.length
      ? `${plural(jobs.length, "new job", "new jobs")} and ${aTip} for you`
      : `${aTip[0]!.toUpperCase()}${aTip.slice(1)} for you`
    const [best] = jobs
    return {
      subject: title,
      heading: title,
      preview: best ? [best.title, whoAndWhere(best)].filter(Boolean).join(" · ") : tip.title,
      body: (
        <>
          <Paragraph>{intro}</Paragraph>
          {jobs.length ? (
            <>
              <SectionTitle>New jobs for you</SectionTitle>
              <ItemList items={jobRows(jobs, links)} />
            </>
          ) : null}
          <SectionTitle>
            {tip.about === "cv" ? "One tip for your CV" : "One tip for your interviews"}
          </SectionTitle>
          <ItemList
            items={[
              tip.about === "cv"
                ? { ...tipRow(tip), href: links.to("/app/cv"), action: "Open your CV" }
                : {
                    ...tipRow(tip),
                    href: links.to("/app/interviews"),
                    action: "Practise with Lynx",
                  },
            ]}
          />
          {note?.trim() ? (
            <>
              <SectionTitle>From the Hyperlynx team</SectionTitle>
              {note
                .trim()
                .split(/\n\s*\n/)
                .map((paragraph) => (
                  <Paragraph key={paragraph}>{paragraph}</Paragraph>
                ))}
            </>
          ) : null}
        </>
      ),
      reason:
        "You get this on Tuesdays because you asked for the newsletter. Lynx, our AI, picked the jobs and wrote the tip from your profile, CV and interviews.",
    }
  },

  test: (_data, { to }) => ({
    subject: "Test email from Hyperlynx",
    heading: "Sending works",
    preview: "This is a test from the admin console.",
    body: (
      <>
        <Paragraph>
          This is a test from the admin console. If it reached your inbox and not your spam folder,
          the domain is set up correctly.
        </Paragraph>
        <ButtonLink href={to("/admin/emails")}>Open the send log</ButtonLink>
      </>
    ),
    reason: "You get this because you pressed Send a test.",
  }),
}

/** Made-up data for the admin's previews and tests (policy PRIV-01). */
export const SAMPLES: { [K in TemplateName]: EmailData[K] } = {
  application_status: {
    title: "You're shortlisted for Staff Nurse, ICU",
    body: "Gulf Care Hospital shortlisted your application. They may contact you.",
    href: "/app/applications",
  },
  interview_reviewed: {
    title: "Your interview is reviewed: the result stands",
    body: "Our team looked at the moments the camera check flagged and cleared them.",
    href: "/app/interviews",
  },
  job_invite: {
    title: "Harbour Data invites you to apply for Data Analyst",
    body: "They found your profile in Hyperlynx's candidate search. Read the job and apply if it interests you.",
    href: "/app/opportunities",
  },
  company_approved: {
    title: "Harbour Data is approved: you can publish jobs",
    href: "/recruiter",
  },
  company_rejected: {
    title: "Harbour Data wasn't approved",
    body: "The website doesn't open. Add one we can check.",
    href: "/recruiter",
  },
  colleague_invite: {
    companyName: "Harbour Data",
    inviterName: "Rita Sample",
    url: "https://example.com/recruiter/join",
  },
  applicant_digest: {
    jobs: [
      { id: "00000000-0000-4000-8000-000000000001", title: "Data Analyst", count: 4 },
      { id: "00000000-0000-4000-8000-000000000002", title: "Receptionist, front desk", count: 1 },
    ],
  },
  review_digest: { companies: 2, interviews: 1 },
  job_alert: {
    jobs: [
      {
        id: "00000000-0000-4000-8000-000000000011",
        title: "Staff Nurse, ICU",
        company: "Gulf Care Hospital",
        city: "Dubai",
        country: "AE",
        affiliated: true,
        reason: "Your two years in intensive care match what they ask for.",
      },
      {
        id: "00000000-0000-4000-8000-000000000012",
        title: "Registered Nurse, emergency department",
        company: "Rhein Klinik",
        city: "Cologne",
        country: "DE",
        reason: "They train nurses from abroad and ask for the B1 German you're working on.",
      },
      {
        id: "00000000-0000-4000-8000-000000000013",
        title: "Clinical support specialist",
        company: "Medline Sample",
        remote: true,
        reason: "Uses your ward experience, and it's open to applicants in India.",
      },
    ],
  },
  newsletter: {
    issue: "2027-01-05",
    intro:
      "Both new roles ask for ward experience like yours. Start with the day shift in Abu Dhabi: you said you prefer days.",
    jobs: [
      {
        id: "00000000-0000-4000-8000-000000000021",
        title: "Registered Nurse, Day Shift",
        company: "Sample Care Clinics",
        city: "Abu Dhabi",
        country: "AE",
        affiliated: true,
        reason: "Day shifts, as you prefer, and your IELTS 7.5 fits.",
      },
      {
        id: "00000000-0000-4000-8000-000000000022",
        title: "Staff Nurse, ICU",
        company: "Gulf Care Hospital",
        city: "Dubai",
        country: "AE",
        reason: "Your years as a staff nurse match what they ask for.",
      },
    ],
    tip: {
      about: "cv",
      title: "Show your ACLS certificate if you have it",
      text: "Both jobs this week ask for ACLS, and your CV lists only BLS. If you have ACLS, add it under Certificates with the date it is valid until, so a recruiter sees it before they read on.",
    },
  },
  test: {},
}

export const TEMPLATE_NAMES = Object.keys(TEMPLATES) as TemplateName[]

import { expect, type Page } from "@playwright/test"

/** Synthetic people only (policy PRIV-01). Unique per run so tests never collide. */
export function testEmail(label: string, domain = "example.test") {
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`
  return `e2e-${label}-${stamp}@${domain}`
}

export const PASSWORD = "E2eLynx2026pass"

export async function signUp(
  page: Page,
  path: "/signup" | "/recruiters/signup",
  person: { name: string; email: string; password?: string }
) {
  await page.goto(path)
  await page.getByLabel("Full name").fill(person.name)
  await page.getByLabel(/^(Work email|Email)$/).fill(person.email)
  await page.getByLabel("Password").fill(person.password ?? PASSWORD)
  await page.getByRole("button", { name: "Create account" }).click()
}

export async function logIn(
  page: Page,
  path: "/login" | "/recruiters/login",
  email: string,
  password = PASSWORD
) {
  await page.goto(path)
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password").fill(password)
  await page.getByRole("button", { name: "Log in", exact: true }).click()
}

export async function logOut(page: Page) {
  await page.getByRole("button", { name: "Log out" }).click()
  await expect(page).toHaveURL(/\/$/)
}

/**
 * Our error/notice box. Next.js also renders a hidden role="alert" route
 * announcer, so always match by text.
 */
export async function expectAlert(page: Page, text: string) {
  await expect(page.getByRole("alert").filter({ hasText: text })).toBeVisible()
}

/** Signs up a candidate and finishes onboarding with minimal answers (no CV). */
export async function onboardedCandidate(page: Page, name: string, label: string) {
  const email = testEmail(label)
  await signUp(page, "/signup", { name, email })
  await expect(page).toHaveURL(/\/app\/onboarding$/)
  await page.getByRole("link", { name: /Skip for now/ }).click()
  await page.getByLabel("Roles you're looking for").fill("Data Analyst")
  await page.getByText("Netherlands").click()
  await page.getByLabel("Work experience").selectOption("junior")
  await page.getByLabel("Highest education").selectOption("masters")
  await page.getByText("A new job (I'm working now)").click()
  await page.getByLabel("Work authorization").selectOption("needs_sponsorship")
  await page.getByRole("button", { name: "Continue" }).click()
  await page.getByRole("button", { name: "Finish" }).click()
  await expect(page).toHaveURL(/\/app$/)
  return email
}

/** apps/api/.env.local, written by `pnpm db:env`. */
async function localApiEnv(): Promise<Record<string, string>> {
  const { readFileSync } = await import("node:fs")
  const { join } = await import("node:path")
  const root = join(import.meta.dirname, "..", "..", "..")
  return Object.fromEntries(
    readFileSync(join(root, "apps", "api", ".env.local"), "utf8")
      .split(/\r?\n/)
      .filter((line) => line.includes("="))
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)])
  )
}

/** Supabase client with the local stack's secret key. */
async function localAdminClient() {
  const { createClient } = await import("@supabase/supabase-js")
  const env = await localApiEnv()
  return createClient(env.SUPABASE_URL!, env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false },
  })
}

/** The turn-off link our emails carry for a test user (apps/api emails/links.ts). */
export async function emailTurnOffPath(email: string, category: string) {
  const { createHmac } = await import("node:crypto")
  const { EMAIL_LINK_SECRET } = await localApiEnv()
  const admin = await localAdminClient()
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 })
  const user = data.users.find((u) => u.email === email)
  if (!user) throw new Error(`no user ${email}`)
  const signature = createHmac("sha256", EMAIL_LINK_SECRET!)
    .update(`email-link:v1:${user.id}:${category}`)
    .digest("base64url")
  return `/unsubscribe?token=${user.id}.${category}.${signature}`
}

/** The first link to the website's login emails in the newest local mail for `email`. */
export async function loginEmailLink(email: string): Promise<string> {
  let link: string | undefined
  await expect(async () => {
    const found = await fetch(
      `http://127.0.0.1:54324/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`
    ).then((r) => r.json() as Promise<{ messages: { ID: string }[] }>)
    expect(found.messages.length).toBeGreaterThan(0)
    const mail = await fetch(`http://127.0.0.1:54324/api/v1/message/${found.messages[0]!.ID}`).then(
      (r) => r.json() as Promise<{ HTML: string }>
    )
    link = [...mail.HTML.matchAll(/href="([^"]+)"/g)]
      .map((m) => m[1]!.replaceAll("&amp;", "&"))
      .find((href) => href.includes("token"))
    expect(link).toBeTruthy()
  }).toPass({ timeout: 15_000 })
  return link!
}

/** Gives a test user the admin role in the local database. */
export async function makeAdmin(email: string) {
  const admin = await localAdminClient()
  const { error } = await admin.rpc("set_user_role", { target_email: email, new_role: "admin" })
  if (error) throw error
}

/**
 * Seeds a CV that Lynx has "already read" (the sample CV) for a test user,
 * straight into the local database: the e2e stack has no AI service. Uses
 * the local stack's secret key from apps/api/.env.local (written by db:env).
 */
export async function seedParsedCv(email: string) {
  const { readFileSync } = await import("node:fs")
  const { join } = await import("node:path")
  const root = join(import.meta.dirname, "..", "..", "..")
  const admin = await localAdminClient()
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 })
  const user = users.users.find((u) => u.email === email)
  if (!user) throw new Error(`no user ${email}`)
  const path = `${user.id}/e2eseeded01.pdf`
  const pdf = readFileSync(
    join(root, "apps", "web", "public", "samples", "hyperlynx-sample-cv.pdf")
  )
  await admin.storage
    .from("cvs")
    .upload(path, pdf, { contentType: "application/pdf", upsert: true })
  const { data: cv, error } = await admin
    .from("cvs")
    .insert({
      user_id: user.id,
      storage_path: path,
      file_name: "Sample CV.pdf",
      media_type: "application/pdf",
      size_bytes: pdf.length,
      status: "parsed",
    })
    .select("id")
    .single()
  if (error) throw error
  const data = JSON.parse(
    readFileSync(join(root, "packages", "shared", "fixtures", "cv-sample.json"), "utf8")
  )
  const { error: versionError } = await admin.from("cv_versions").insert({
    cv_id: cv.id,
    user_id: user.id,
    version: 1,
    source: "parsed",
    label: "Original",
    data,
  })
  if (versionError) throw versionError
  return cv.id as string
}

/** Gives a test candidate a place in the Core Program, as a personal link would (9.2). */
export async function seedCustomer(email: string, name: string) {
  const admin = await localAdminClient()
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 })
  const user = users.users.find((u) => u.email === email)
  if (!user) throw new Error(`no user ${email}`)
  const { data: source, error } = await admin
    .from("customer_sources")
    .insert({ kind: "partner", name: `Sample Partner ${user.id.slice(0, 8)}` })
    .select("id")
    .single()
  if (error) throw error
  const { data: place, error: noPlace } = await admin
    .from("enrolments")
    .insert({
      programme_id: "core-dubai",
      source_id: source.id,
      user_id: user.id,
      status: "joined",
      joined_at: new Date().toISOString(),
      name,
      email,
      phone: "+919000000001",
    })
    .select("id")
    .single()
  if (noPlace) throw noPlace
  return place.id as string
}

/**
 * What Lynx reads for a customer's started form (9.3), straight into the local
 * database: the e2e stack has no AI service. Their LinkedIn profile, one job
 * filled in from it, and one question.
 */
export async function seedIntakeReading(place: string) {
  const { randomUUID } = await import("node:crypto")
  const admin = await localAdminClient()
  const { data: form, error } = await admin
    .from("intakes")
    .select("user_id, answers")
    .eq("enrolment_id", place)
    .single()
  if (error) throw error
  const { data: version, error: noCv } = await admin
    .from("cv_versions")
    .select("id, data")
    .eq("user_id", form.user_id)
    .single()
  if (noCv) throw noCv
  const path = `${form.user_id}/e2eprofile01.pdf`
  const { error: notSaved } = await admin
    .from("intakes")
    .update({
      linkedin_path: path,
      linkedin_name: "Profile.pdf",
      linkedin_data: version.data,
      read_from: `${version.id}:${path}`,
      answers: {
        ...form.answers,
        jobs: [
          {
            ...{ key: randomUUID(), title: "Accountant", company: "Sample Traders" },
            ...{ location: "Pune", start: "Jan 2023", end: "Present" },
            ...{ scope: "I looked after supplier payments", team: "", tools: "SAP", results: "" },
          },
        ],
        questions: [
          {
            ...{ id: randomUUID(), question: "Have you filed VAT returns in the UAE?" },
            ...{ why: "The Senior Accountant posting asks for it", answer: "", skipped: false },
          },
        ],
      },
    })
    .eq("enrolment_id", place)
  if (notSaved) throw notSaved
}

/**
 * Lists a test candidate in recruiter search as the index run would (6.1),
 * straight into the local database (the e2e stack has no embedding service):
 * their latest CV, its search document and skills, and a placeholder
 * embedding. The candidate must already be visible to recruiters.
 */
export async function seedSearchListing(
  email: string,
  listing: { headline: string; skills: string[]; years: number; document: string }
) {
  const admin = await localAdminClient()
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 })
  const user = users.users.find((u) => u.email === email)
  if (!user) throw new Error(`no user ${email}`)
  const { data: version, error: noCv } = await admin
    .from("cv_versions")
    .select("id")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .single()
  if (noCv) throw noCv
  const { data, error } = await admin
    .from("candidate_search")
    .update({
      listed: true,
      cv_version_id: version.id,
      headline: listing.headline,
      skills: listing.skills,
      years_experience: listing.years,
      document: listing.document,
      embedding: `[${Array.from({ length: 768 }, () => 0.1).join(",")}]`,
      requested_at: null,
      indexed_at: new Date().toISOString(),
    })
    .eq("user_id", user.id)
    .select("user_id")
  if (error) throw error
  if (!data?.length) throw new Error(`${email} isn't visible to recruiters`)
}

/**
 * Seeds one job and ranks it as a strong match for a test user, straight into
 * the local database (the e2e stack runs no ingestion or matcher). Returns a
 * function that removes the job again (its match and saves go with it).
 */
export async function seedMatchedJob(email: string, title: string) {
  const admin = await localAdminClient()
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 })
  const user = users.users.find((u) => u.email === email)
  if (!user) throw new Error(`no user ${email}`)
  const externalId = `e2e-${Date.now()}`
  const { data: job, error } = await admin
    .from("jobs")
    .insert({
      source_id: "jobicy",
      external_id: externalId,
      url: `https://example.test/jobs/${externalId}`,
      title,
      company: "Example Analytics",
      location: "Amsterdam, Netherlands",
      country: "NL",
      city: "Amsterdam",
      employment_type: "full_time",
      field: "data_ai",
      posted_at: new Date().toISOString(),
      dedupe_key: externalId,
    })
    .select("id")
    .single()
  if (error) throw error
  const { error: matchError } = await admin.from("job_matches").insert({
    user_id: user.id,
    job_id: job.id,
    rank: 1,
    score: 0.81,
    label: "strong",
    reason: "Your SQL and dashboard work fits this analyst role.",
    reranked: true,
  })
  if (matchError) throw matchError
  return async () => {
    await admin.from("jobs").delete().eq("id", job.id)
  }
}

/** A unique company email domain, so tests never share a company. */
export function testDomain(label: string) {
  return `${label}-${Date.now()}${Math.floor(Math.random() * 1000)}.example`
}

/** Signs up a recruiter and creates their company (pending review). */
export async function recruiterWithCompany(page: Page, name: string, company: string) {
  const domain = testDomain(company.toLowerCase().replace(/[^a-z0-9]+/g, "-"))
  const email = testEmail(name.split(" ")[0]!.toLowerCase(), domain)
  await signUp(page, "/recruiters/signup", { name, email })
  await expect(page).toHaveURL(/\/recruiter\/onboarding$/)
  await page.getByLabel("Company name").fill(company)
  await page.getByRole("button", { name: "Send for review" }).click()
  await expect(page).toHaveURL(/\/recruiter$/)
  return { email, domain }
}

/** Approves a company straight in the local database (the admin queue has its own test). */
export async function approveCompany(domain: string) {
  const admin = await localAdminClient()
  const { error } = await admin
    .from("companies")
    .update({ status: "approved", is_affiliated: true, reviewed_at: new Date().toISOString() })
    .eq("email_domain", domain)
  if (error) throw error
}

/** Fills the job form and publishes it (the company must be approved). */
export async function publishJob(
  page: Page,
  job: { title: string; country: string; question?: string; requireInterview?: boolean }
) {
  await page.goto("/recruiter/jobs/new")
  await page.getByLabel("Job title").fill(job.title)
  await page.getByLabel("Field of work").selectOption("data_ai")
  await page.getByLabel("Country", { exact: true }).selectOption(job.country)
  await page
    .getByLabel("Job description")
    .fill(
      "You'll turn shipment data into weekly reports for the operations team.\n\nWhat you'll do:\n- Build dashboards\n- Answer questions from managers"
    )
  if (job.question) {
    await page.getByRole("button", { name: "Add a question" }).click()
    await page.getByLabel("Question 1").fill(job.question)
  }
  if (job.requireInterview) {
    // The checkbox is drawn by its label (Checkbox in packages/ui), so click the label.
    await page.getByText("Require a Lynx interview", { exact: true }).click()
    await expect(page.getByLabel("Require a Lynx interview")).toBeChecked()
  }
  await page.getByRole("button", { name: "Publish job" }).click()
  await expect(page).toHaveURL(/\/recruiter\/jobs\/[0-9a-f-]{36}\?saved=published$/)
}

/**
 * Seeds an ended interview that Lynx has "already scored" for a test user,
 * straight into the local database (the e2e stack has no AI service or
 * LiveKit). A technical interview scoring 76 by default (skills 4, 4, 3, 4,
 * 4); `scored: false` seeds one too short to score. `job` makes it a job
 * interview (5.7) for the posted job with that title: the one it asks for
 * (kind "job") or practice for it.
 */
export async function seedScoredInterview(
  email: string,
  options: {
    kind?: "practice" | "verification" | "job"
    /** The job track (5.7): the title of a job a recruiter published. */
    job?: string
    share?: boolean
    scored?: boolean
    /** A saved recording in the local bucket (5.5), or one already deleted. */
    recording?: "ready" | "deleted"
    shareRecording?: boolean
    /** What proctoring noted (5.6); flagged moments with `snapshot` get a picture in the local bucket. */
    proctoring?: {
      integrity: "clear" | "minor" | "needs_review"
      checks?: string[]
      events?: { kind: string; at: number; durationS: number; snapshot?: boolean }[]
    }
  } = {}
) {
  const {
    kind = "verification",
    share = kind === "verification",
    scored = true,
    recording,
    shareRecording = false,
    proctoring,
  } = options
  const { createHash, randomUUID } = await import("node:crypto")
  const admin = await localAdminClient()
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 })
  const user = users.users.find((u) => u.email === email)
  if (!user) throw new Error(`no user ${email}`)
  const ended = new Date(Date.now() - 60 * 60_000)
  let forJob: Record<string, unknown> = {}
  if (options.job) {
    const { data: posting, error: notFound } = await admin
      .from("job_postings")
      .select("id, job_id, title, companies(name)")
      .eq("title", options.job)
      .single()
    if (notFound) throw notFound
    const p = posting as unknown as {
      id: string
      job_id: string
      title: string
      companies: { name: string } | null
    }
    forJob = {
      track: "job",
      job_id: p.job_id,
      job_title: p.title,
      job_company: p.companies?.name ?? null,
      posting_id: kind === "job" ? p.id : null,
    }
  }
  const skills = (
    options.job
      ? [
          ["communication", 4, "I compared the totals with the finance sheet every month"],
          ["role_knowledge", 4, "I used window functions to compute week-over-week change"],
          ["experience", 4, "I built the weekly sales dashboard the managers use"],
          ["problem_solving", 3, null],
          ["motivation", 4, "I want to build the reports your operations team relies on"],
        ]
      : [
          ["communication", 4, "I compared the totals with the finance sheet every month"],
          ["knowledge", 4, "I used window functions to compute week-over-week change"],
          ["problem_solving", 3, null],
          ["hands_on", 4, "I built the weekly sales dashboard the managers use"],
          ["rigour", 4, "I traced it to refunds and added them to the view"],
        ]
  ) as [string, number, string | null][]
  const { data, error } = await admin
    .from("interviews")
    .insert({
      candidate_id: user.id,
      kind,
      track: "technical",
      status: "completed",
      room_name: `e2e-${randomUUID()}`,
      agent_key_hash: createHash("sha256").update(randomUUID()).digest("hex"),
      ...forJob,
      share_results: kind === "verification" && share,
      share_recording: kind === "verification" && share && shareRecording,
      started_at: new Date(ended.getTime() - 12 * 60_000).toISOString(),
      ended_at: ended.toISOString(),
      duration_s: 720,
      end_reason: "finished_by_lynx",
      ...(proctoring
        ? {
            proctoring_started_at: new Date(ended.getTime() - 12 * 60_000).toISOString(),
            proctoring_checks: proctoring.checks ?? ["face", "phone", "tab", "fullscreen"],
            integrity: proctoring.integrity,
          }
        : {}),
      transcript: [
        { role: "interviewer", text: "Walk me through your sales dashboard.", at: 40 },
        { role: "candidate", text: "I built the weekly sales dashboard the managers use.", at: 45 },
      ],
      ...(scored
        ? {
            score_status: "done",
            score: 76,
            scored_at: ended.toISOString(),
            scorecard: {
              overall: 76,
              skills: skills.map(([skill, score, evidence]) => ({
                skill,
                score,
                evidence,
                note: `You showed ${skill.replace("_", " ")} with a real example.`,
              })),
              strengths: ["You checked your numbers against another source."],
              improvements: ["Say what you would automate next time."],
              questions: [
                {
                  n: 1,
                  topic: "The sales dashboard",
                  stronger: "Name the users and what changed.",
                },
              ],
              model: "e2e-seed",
              rubric: "2026-12-09",
            },
          }
        : { score_status: "skipped" }),
    })
    .select("id")
    .single()
  if (error) throw error
  const id = data.id as string
  if (recording) {
    // A few bytes stand in for the video: the pages only need a playable link.
    const path = `${user.id}/${id}.webm`
    if (recording === "ready") {
      const file = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], { type: "video/webm" })
      const { error: upload } = await admin.storage
        .from("interview-recordings")
        .upload(path, file, { contentType: "video/webm", upsert: true })
      if (upload) throw upload
    }
    const saved = new Date(ended.getTime() + 60_000).toISOString()
    const { error: update } = await admin
      .from("interviews")
      .update({
        recording_status: recording,
        recording_path: recording === "ready" ? path : null,
        recording_media_type: "video/webm",
        recording_bytes: 4,
        recording_requested_at: ended.toISOString(),
        recording_saved_at: saved,
      })
      .eq("id", id)
    if (update) throw update
  }
  for (const event of proctoring?.events ?? []) {
    let snapshotPath: string | null = null
    if (event.snapshot) {
      // The smallest valid JPEG: the pages only need a picture to link to.
      snapshotPath = `${user.id}/${id}-${randomUUID()}.jpg`
      const jpeg = Buffer.from(
        "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
        "base64"
      )
      const { error: upload } = await admin.storage
        .from("proctoring-snapshots")
        .upload(snapshotPath, new Blob([jpeg], { type: "image/jpeg" }), {
          contentType: "image/jpeg",
          upsert: true,
        })
      if (upload) throw upload
    }
    const { error: insert } = await admin.from("interview_proctoring_events").insert({
      interview_id: id,
      kind: event.kind,
      at_s: event.at,
      duration_s: event.durationS,
      snapshot_path: snapshotPath,
    })
    if (insert) throw insert
  }
  return id
}

/** Saves a fact Lynx knows about a test user (as the chat would, 7.2); returns its id. */
export async function seedLynxFact(email: string, category: string, text: string) {
  const admin = await localAdminClient()
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 })
  const user = users.users.find((u) => u.email === email)
  if (!user) throw new Error(`no user ${email}`)
  const { data, error } = await admin
    .from("lynx_facts")
    .insert({ user_id: user.id, category, text, source: "chat" })
    .select("id")
    .single()
  if (error) throw error
  return data.id as string
}

/**
 * Seeds a saved Lynx chat (7.1) for a test user, straight into the local
 * database: the e2e stack has no AI service to write Lynx's side. One question
 * and Lynx's answer; `cards` go on the answer (7.2).
 */
export async function seedLynxChat(
  email: string,
  title: string,
  turns: [string, string],
  cards: unknown[] = [],
  area: "candidate" | "recruiter" = "candidate"
) {
  const admin = await localAdminClient()
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 })
  const user = users.users.find((u) => u.email === email)
  if (!user) throw new Error(`no user ${email}`)
  const { data: chat, error } = await admin
    .from("lynx_chats")
    .insert({ user_id: user.id, area, title })
    .select("id")
    .single()
  if (error) throw error
  const [question, answer] = turns
  for (const [role, content] of [
    ["user", question],
    ["assistant", answer],
  ] as const) {
    const { error: messageError } = await admin.from("lynx_messages").insert({
      chat_id: chat.id,
      user_id: user.id,
      role,
      content,
      cards: role === "assistant" ? cards : [],
    })
    if (messageError) throw messageError
  }
  return chat.id as string
}

/** A job a recruiter posted, by its title: what Lynx's rewrite card points at (7.4). */
export async function postedJob(title: string) {
  const admin = await localAdminClient()
  const { data, error } = await admin
    .from("job_postings")
    .select("id, description, updated_at")
    .eq("title", title)
    .single()
  if (error) throw error
  return data as { id: string; description: string; updated_at: string }
}

/**
 * A customer whose form is in, with drafts of their results as the nightly job
 * writes them (9.4): the e2e stack has no AI service. The third CV and the
 * roadmap aren't there yet.
 */
export async function seedResults(place: string, postings: string[]) {
  const { readFileSync } = await import("node:fs")
  const { join } = await import("node:path")
  const fixture = (name: string) =>
    JSON.parse(
      readFileSync(join(import.meta.dirname, "../../../packages/shared/fixtures", name), "utf8")
    )
  const sample = fixture("results-sample.json")
  const cv = fixture("cv-sample.json")
  const admin = await localAdminClient()
  const { data: enrolment } = await admin
    .from("enrolments")
    .select("user_id")
    .eq("id", place)
    .single()
  const user = enrolment?.user_id as string
  const now = new Date().toISOString()
  const { error } = await admin.from("intakes").insert({
    ...{ enrolment_id: place, user_id: user, status: "submitted", cv_data: cv },
    ...{ submitted_at: now, started_at: now, due_at: new Date(Date.now() + 12e8).toISOString() },
    ...{ linkedin_name: "Profile.pdf", linkedin_path: `${user}/e2eprofile02.pdf` },
    answers: {
      about: {
        ...{ passportName: "", nationality: "", phone: "", city: "Pune", linkedinUrl: "" },
        ...{ uaeStatus: null, experienceYears: 5, noticeDays: 30, weeklyHours: "3_to_5" },
        notes: "",
      },
      targets: postings.map((title) => ({
        ...{ title, company: "Sample Company", link: "", posting: "A sample posting.", fit: "" },
      })),
      mainTarget: 0,
      goals: {
        ...{ startWithin: "3_months", currentPackage: "", targetPackage: "" },
        ...{ applications: 20, replies: 1, interviews: 0 },
      },
      ...{ jobs: [], questions: [] },
    },
  })
  if (error) throw error
  const { data: states, error: noStates } = await admin.rpc("draft_states", { p_enrolment: place })
  if (noStates) throw noStates
  const told = states[0].facts_at
  const drafts = [
    { kind: "cv", target: 1, data: { cv, missing: sample.missing }, checks: sample.checks },
    { kind: "cv", target: 2, data: { cv, missing: [] }, checks: [sample.checks[0]] },
    { kind: "linkedin", target: 0, data: sample.linkedin, checks: [sample.checks[0]] },
  ]
  for (const { kind, target, data, checks } of drafts) {
    const { data: one, error: notMade } = await admin
      .from("deliverables")
      .insert({ enrolment_id: place, kind, target })
      .select("id")
      .single()
    if (notMade) throw notMade
    const open = checks.filter((c: { verdict: string }) => c.verdict === "open").length
    const { error: notKept } = await admin.from("deliverable_versions").insert({
      ...{ deliverable_id: one.id, version: 1, author: "lynx", data, checks },
      ...{ open_checks: open, facts_at: told },
    })
    if (notKept) throw notKept
  }
}

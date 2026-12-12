import { beforeAll, describe, expect, it, vi } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import type { LynxCard, LynxStreamEvent } from "../../shared/lynx.js"
import { memoryApplications } from "../../testing/applications.js"
import { CANDIDATE, fakeAdmin, SAMPLE, testAuth, usage } from "../../testing/helpers.js"
import { memoryInterviews } from "../../testing/interviews.js"
import { memoryLynx } from "../../testing/lynx.js"
import { memoryPostings } from "../../testing/postings.js"
import { memoryRecruiters } from "../../testing/recruiters.js"
import { memorySearches, poolCandidate } from "../../testing/search.js"
import { AiError, type AiClient, type AiStreamEvent } from "../ai/client.js"
import type { PostingFields } from "../postings/store.js"
import { recruiterContext } from "./recruiter.js"
import { shortName, withoutContacts } from "./recruiter-tools.js"

const ADA = "a0000000-0000-4000-8000-000000000001"
const CY = "a0000000-0000-4000-8000-000000000003"
const PEOPLE = {
  [ADA]: { full_name: "Ada Lovelace", email: "ada@acme.example" },
  [CY]: { full_name: "Cy Ng", email: "cy@other.example" },
}
const ROLES = { [ADA]: "recruiter", [CY]: "recruiter", [CANDIDATE]: "candidate" }
const CV_VERSION = "c1000000-0000-4000-8000-000000000001"
const UNKNOWN = "0c9d2a6e-4f1b-4e7a-9c3d-1a2b3c4d5e01"

const JOB: PostingFields = {
  title: "ICU Staff Nurse",
  employment_type: "full_time",
  field: "healthcare",
  seniority: "mid",
  country: "AE",
  city: "Dubai",
  remote: false,
  salary_min: 9000,
  salary_max: 12000,
  salary_currency: "AED",
  salary_period: "month",
  description: "Care for ICU patients on rotating shifts. ".repeat(5).trim(),
  deadline: null,
  screening_questions: ["Do you hold a DHA licence?"],
  require_interview: false,
}

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

type Call = [string, Record<string, unknown>]
type Draft = { description: string; left_out: string[] } | "capped"
const DRAFT = { description: "A clear new description of the job. ".repeat(6).trim(), left_out: [] }

/** Lynx calls `round`'s tools, then says "Done.". */
function fakeAi(draft: Draft = DRAFT) {
  const rounds: Call[][] = []
  const sent: {
    path: string
    body: { context: unknown; messages: { content: string }[]; steps?: { results: unknown[] }[] }
  }[] = []
  const asked: { task: string; path: string; body: Record<string, unknown> }[] = []
  const stream = vi.fn(async (_task: string, path: string, body: unknown) => {
    sent.push({ path, body: structuredClone(body) as (typeof sent)[number]["body"] })
    const round = rounds.shift()
    return (async function* (): AsyncGenerator<AiStreamEvent, void> {
      if (!round) return yield { type: "text", delta: "Done." }
      const calls = round.map(([name, args], i) => ({ id: `call-${i}`, name, args }))
      yield { type: "tool_calls", calls }
    })()
  })
  const call = vi.fn(async (task: string, path: string, body: Record<string, unknown>) => {
    asked.push({ task, path, body })
    if (task === "candidate_query") {
      return {
        text: "ICU nurse",
        countries: ["AE"],
        min_years: 3,
        verified_only: false,
        ignored: ["young"],
        embedding: Array.from({ length: 768 }, () => 0.01),
        usage: usage(task),
      }
    }
    if (draft === "capped") throw new AiError("capped", "cap")
    return { ...draft, usage: usage(task) }
  })
  const client = { usedToday: async () => 0, stream, call } as unknown as AiClient
  return { client, rounds, sent, asked }
}

async function setup(
  options: { status?: "approved" | "pending"; draft?: Draft; company?: false } = {}
) {
  const ai = fakeAi(options.draft)
  const lynx = memoryLynx({ [ADA]: "Ada Lovelace" })
  const recruiters = memoryRecruiters(PEOPLE)
  const postings = memoryPostings()
  const pool = Array.from({ length: 7 }, (_, i) => poolCandidate(i + 1))
  const searches = memorySearches(pool)
  const listed: Parameters<typeof memoryApplications>[0]["postings"] = []
  const applications = memoryApplications({
    postings: listed,
    cvVersions: { [CV_VERSION]: CANDIDATE },
    candidates: {
      [CANDIDATE]: { full_name: "Asha Rao", email: "asha@mail.example", phone: "+91 98765 43210" },
    },
  })
  const app = await buildApp(readEnv({ NODE_ENV: "test", AI_SERVICE_URL: "http://ai.test" }), {
    verifyToken: auth.verifyToken,
    supabaseAdmin: fakeAdmin(ROLES),
    aiClient: ai.client,
    lynxStore: lynx.store,
    recruiterStore: recruiters.store,
    postingStore: postings.store,
    searchStore: searches.store,
    applicationStore: applications.store,
    interviewStore: memoryInterviews().store,
  })
  const headers = await auth.bearer(ADA, { email: PEOPLE[ADA]!.email })
  let companyId = ""
  if (options.company !== false) {
    await app.inject({
      method: "POST",
      url: "/recruiter/company",
      headers,
      payload: { name: "Acme", website: "acme.example", country: "AE", about: "Three clinics." },
    })
    companyId = [...recruiters.companies.values()][0]!.id
    recruiters.companies.get(companyId)!.status = options.status ?? "approved"
  }

  /** Sends a message; Lynx plays the rounds of tools, then answers. */
  async function say(rounds: Call[][], payload: object = {}) {
    ai.rounds.push(...rounds)
    const res = await app.inject({
      method: "POST",
      url: "/recruiter/lynx/messages",
      headers,
      payload: { content: "Can you help?", ...payload },
    })
    expect(res.statusCode).toBe(200)
    const events = res.body
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as LynxStreamEvent)
    const done = events.find((e) => e.type === "done")!
    const results = (ai.sent.at(-1)!.body.steps ?? []).flatMap((s) => s.results) as {
      content: Record<string, unknown>
    }[]
    return { events, message: done.message, results: results.map((r) => r.content) }
  }
  const act = async (messageId: string, action: string, index = 0) =>
    app.inject({
      method: "POST",
      url: `/recruiter/lynx/messages/${messageId}/cards/${index}`,
      headers,
      payload: { action },
    })
  const openChat = async (id: string) =>
    app.inject({ method: "GET", url: `/recruiter/lynx/chats/${id}`, headers })
  /** A published job with one application to it. */
  async function jobWithApplicant() {
    const job = await postings.store.create(companyId, ADA, JOB)
    await postings.store.setStatus(companyId, job.id, "published")
    listed.push({
      id: job.id,
      jobId: job.job_id!,
      companyId,
      title: job.title,
      companyName: "Acme",
      questions: JOB.screening_questions,
      open: true,
    })
    const applicationId = await applications.store.create(
      CANDIDATE,
      job.id,
      CV_VERSION,
      ["Yes, call me on +91 98765 43210"],
      "Asha Rao here: asha@mail.example"
    )
    return { job, applicationId }
  }
  return {
    app,
    ai,
    lynx,
    recruiters,
    postings,
    searches,
    pool,
    applications,
    companyId,
    headers,
    say,
    act,
    openChat,
    jobWithApplicant,
  }
}

const cardOf = <K extends LynxCard["kind"]>(cards: LynxCard[], kind: K) =>
  cards.find((c) => c.kind === kind) as Extract<LynxCard, { kind: K }>

describe("Lynx for recruiters (7.4)", () => {
  it("talks to recruiters about their company, in an area of its own", async () => {
    const ctx = await setup()
    await ctx.say([], { page: "/recruiter/jobs" })
    expect(ctx.ai.sent[0]).toMatchObject({
      path: "/v1/lynx/recruiter/chat",
      body: {
        context: {
          first_name: "Ada",
          page: "/recruiter/jobs",
          company: {
            name: "Acme",
            status: "approved",
            country: "United Arab Emirates",
            about: "Three clinics.",
          },
        },
      },
    })
    expect(ctx.lynx.chats.map((c) => c.area)).toEqual(["recruiter"])
  })

  it("keeps each role on its own side", async () => {
    const ctx = await setup()
    const candidate = await auth.bearer(CANDIDATE)
    const recruiterPath = await ctx.app.inject({
      method: "GET",
      url: "/recruiter/lynx/chats",
      headers: candidate,
    })
    const candidatePath = await ctx.app.inject({
      method: "GET",
      url: "/lynx/chats",
      headers: ctx.headers,
    })
    expect([recruiterPath.statusCode, candidatePath.statusCode]).toEqual([403, 403])
  })

  it("doesn't let one recruiter open another's chat", async () => {
    const ctx = await setup()
    await ctx.say([])
    const res = await ctx.app.inject({
      method: "GET",
      url: `/recruiter/lynx/chats/${ctx.lynx.chats[0]!.id}`,
      headers: await auth.bearer(CY, { email: PEOPLE[CY]!.email }),
    })
    expect(res.statusCode).toBe(404)
  })

  it("has no memory tools, and says so when the model invents one", async () => {
    const ctx = await setup()
    const { results } = await ctx.say([[["remember", { category: "goal", text: "Hires nurses" }]]])
    expect(results[0]).toEqual({ error: "There is no tool called remember." })
  })

  it("helps before there is a company, without its tools", async () => {
    const ctx = await setup({ company: false })
    const { results } = await ctx.say([[["my_jobs", { status: null }]]])
    expect(results[0]!.error).toMatch(/haven't set up their company/)
    expect(ctx.ai.sent[0]!.body.context).toMatchObject({ company: null })
  })
})

describe("jobs and applicants", () => {
  it("lists the company's jobs and reads one, with what is missing to publish", async () => {
    const ctx = await setup()
    const draft = await ctx.postings.store.create(ctx.companyId, ADA, {
      ...JOB,
      description: "Short.",
    })
    await ctx.postings.store.create("another-company", CY, { ...JOB, title: "Not theirs" })
    const { results } = await ctx.say([
      [["my_jobs", { status: "draft" }]],
      [["read_job", { job_id: draft.id }]],
    ])
    expect(results[0]).toMatchObject({
      total: 1,
      jobs: [{ id: draft.id, place: "Dubai, United Arab Emirates", applicants: 0 }],
    })
    expect(results[1]).toMatchObject({
      salary: "AED 9,000–12,000 a month",
      questions: ["Do you hold a DHA licence?"],
      applicants: { new: 0, withdrawn: 0 },
      before_it_can_be_published: ["a longer description"],
      page: `/recruiter/jobs/${draft.id}`,
    })
  })

  it("never reads another company's job", async () => {
    const ctx = await setup()
    const other = await ctx.postings.store.create("another-company", CY, JOB)
    const { results } = await ctx.say([
      [
        ["read_job", { job_id: other.id }],
        ["list_applicants", { job_id: other.id, stage: null }],
        ["improve_job", { job_id: other.id, instruction: "Make it shorter" }],
        ["search_candidates", { query: "ICU nurse", job_id: other.id }],
      ],
    ])
    expect(results.map((r) => r.error)).toEqual(
      Array(4).fill("Their company has no job with that id; my_jobs lists them.")
    )
    expect(ctx.ai.asked).toEqual([])
  })

  it("reads an application without the full name or contact details", async () => {
    const ctx = await setup()
    const { job, applicationId } = await ctx.jobWithApplicant()
    const details = await ctx.applications.store.getForCompany(ctx.companyId, applicationId)
    vi.spyOn(ctx.applications.store, "getForCompany").mockResolvedValue({
      ...details!,
      cv: {
        label: null,
        version: 1,
        file_name: "asha-rao.pdf",
        data: {
          ...SAMPLE,
          basics: {
            ...SAMPLE.basics,
            name: "Asha Rao",
            email: "asha@mail.example",
            phone: "+91 98765 43210",
            summary: "Asha Rao is an ICU nurse. Call +91 98765 43210.",
          },
        },
      },
    })
    const { results } = await ctx.say([
      [["list_applicants", { job_id: job.id, stage: null }]],
      [["read_applicant", { application_id: applicationId }]],
    ])
    const page = `/recruiter/jobs/${job.id}/applicants`
    expect(results[0]).toMatchObject({
      by_stage: { new: 1, shortlisted: 0 },
      applicants: [{ name: "Asha R.", stage: "new", page: `${page}?applicant=${applicationId}` }],
      page,
    })
    expect(results[1]).toMatchObject({
      name: "Asha R.",
      work_authorization: "needs a work visa or sponsorship",
      note: "Asha R. here: [email left out]",
      answers: [{ answer: "Yes, call me on [phone left out]" }],
      cv: { sections: { summary: "Asha R. is an ICU nurse. Call [phone left out]." } },
    })
    const text = JSON.stringify(results)
    expect(text).not.toMatch(/Asha Rao|asha@|98765|asha-rao\.pdf/)
  })

  it("shows a company waiting for approval no candidates or applicants", async () => {
    const ctx = await setup({ status: "pending" })
    const job = await ctx.postings.store.create(ctx.companyId, ADA, JOB)
    const { results } = await ctx.say([
      [
        ["list_applicants", { job_id: job.id, stage: null }],
        ["read_applicant", { application_id: UNKNOWN }],
        ["search_candidates", { query: "ICU nurse", job_id: null }],
        ["read_job", { job_id: job.id }],
      ],
    ])
    for (const r of results.slice(0, 3)) expect(r.error).toMatch(/hasn't approved/)
    expect(results[3]).toMatchObject({
      applicants: "hidden until the company is approved",
      before_it_can_be_published: ["the Hyperlynx team approves the company"],
    })
    expect(ctx.searches.runs).toEqual([])
  })
})

describe("candidate search in the chat", () => {
  const search: Call[][] = [
    [["search_candidates", { query: "young ICU nurse in Dubai", job_id: null }]],
  ]

  it("runs the page's search, shows short names, and saves none of the people", async () => {
    const ctx = await setup()
    const { message, results, events } = await ctx.say(search)

    expect(ctx.ai.asked.map((a) => a.task)).toEqual(["candidate_query"])
    expect(results[0]).toMatchObject({
      total: 7,
      left_out_of_the_search: ["young"],
      understood: { words: "ICU nurse", countries: ["United Arab Emirates"], min_years: 3 },
    })
    const people = results[0]!.candidates as Record<string, unknown>[]
    expect(people).toHaveLength(5)
    // The model gets no id it could put in a link to a full profile.
    expect(JSON.stringify(people)).not.toContain(ctx.pool[0]!.candidate_id)

    const card = cardOf(message.cards, "candidates")
    expect(card).toMatchObject({ query: "young ICU nurse in Dubai", total: 7 })
    expect(card.items).toHaveLength(5)
    expect(card.items![0]).toMatchObject({ id: ctx.pool[0]!.candidate_id, name: "Person 1." })
    expect(events.find((e) => e.type === "card")).toEqual({ type: "card", card })
    expect(JSON.stringify(ctx.lynx.messages.at(-1)!.cards)).not.toContain("Person")
  })

  it("drops people who opted out since, and the card when the search is gone", async () => {
    const ctx = await setup()
    const { message } = await ctx.say(search)
    const { searchId } = cardOf(message.cards, "candidates")
    const chatId = ctx.lynx.chats[0]!.id
    const shown = async () => {
      const body = (await ctx.openChat(chatId)).json() as { messages: { cards: LynxCard[] }[] }
      return cardOf(body.messages.at(-1)!.cards, "candidates")
    }

    ctx.searches.results.get(searchId)!.splice(0, 1)
    expect(await shown()).toMatchObject({
      total: 6,
      items: [{ name: "Person 2." }, {}, {}, {}, {}],
    })

    // The next message carries the people as they are now, for "the second one".
    await ctx.say([], { chatId, content: "Tell me about the second one" })
    const history = ctx.ai.sent.at(-1)!.body.messages
    expect(history[1]!.content).toContain("1. Person 2., Frontend Developer, 4.5 years, Dubai")
    expect(history[1]!.content).not.toContain("Person 1.")

    ctx.searches.rows.delete(searchId)
    const gone = (await ctx.openChat(chatId)).json() as { messages: { cards: LynxCard[] }[] }
    expect(cardOf(gone.messages[1]!.cards, "candidates").items).toBeNull()
  })

  it("hides the people when the company loses its approval", async () => {
    const ctx = await setup()
    await ctx.say(search)
    ctx.recruiters.companies.get(ctx.companyId)!.status = "rejected"
    const body = (await ctx.openChat(ctx.lynx.chats[0]!.id)).json() as {
      messages: { cards: LynxCard[] }[]
    }
    expect(cardOf(body.messages.at(-1)!.cards, "candidates").items).toBeNull()
  })
})

describe("job descriptions from the chat", () => {
  const draftJob = (args: object = {}): Call[][] => [
    [
      [
        "draft_job",
        {
          title: "ICU Staff Nurse",
          employment_type: "full_time",
          seniority: "mid",
          field: "healthcare",
          country: "UAE",
          city: "Dubai",
          remote: false,
          notes: "DHA licence, women only",
          ...args,
        },
      ],
    ],
  ]

  it("drafts a new job and saves it as a draft only when asked", async () => {
    const ctx = await setup({ draft: { ...DRAFT, left_out: ["a gender preference"] } })
    const { message, results } = await ctx.say(draftJob())
    expect(ctx.ai.asked[0]).toMatchObject({
      task: "job_draft",
      body: {
        company: "Acme",
        location: "Dubai, United Arab Emirates",
        field: "Healthcare",
        notes: "DHA licence, women only",
      },
    })
    expect(results[0]).toMatchObject({ left_out_as_unfair: ["a gender preference"] })
    expect(cardOf(message.cards, "job_draft")).toMatchObject({
      status: "proposed",
      leftOut: ["a gender preference"],
      job: { country: "AE", city: "Dubai", description: DRAFT.description },
    })
    expect(ctx.postings.rows.size).toBe(0)

    const res = await ctx.act(message.id, "apply")
    expect(res.statusCode).toBe(200)
    const [saved] = [...ctx.postings.rows.values()]
    expect(saved).toMatchObject({
      title: "ICU Staff Nurse",
      status: "draft",
      country: "AE",
      salary_min: null,
      description: DRAFT.description,
    })
    expect(res.json().card).toMatchObject({ status: "applied", postingId: saved!.id })
    expect((await ctx.act(message.id, "apply")).json()).toEqual({ error: "already_done" })
    expect(ctx.postings.rows.size).toBe(1)
  })

  it("asks for the country, and refuses one it doesn't know", async () => {
    const ctx = await setup()
    const { results } = await ctx.say([
      ...draftJob({ country: null }),
      ...draftJob({ country: "Atlantis" }),
      ...draftJob({ country: null, city: null, remote: true }),
    ])
    expect(results[0]!.error).toMatch(/Ask which country/)
    expect(results[1]!.error).toMatch(/"Atlantis" isn't a country/)
    expect(results[2]).toMatchObject({ drafted: true })
  })

  it("rewrites a job's description, and applies it when nothing changed since", async () => {
    const ctx = await setup()
    const { job } = await ctx.jobWithApplicant()
    const { message, results } = await ctx.say([
      [["improve_job", { job_id: job.id, instruction: "Mention the DHA licence" }]],
    ])
    expect(ctx.ai.asked[0]).toMatchObject({ task: "job_draft", path: "/v1/jobs/rework" })
    expect(ctx.ai.asked[0]!.body).toMatchObject({
      notes: "Mention the DHA licence",
      current: JOB.description,
      salary: "AED 9,000–12,000 a month",
    })
    expect(results[0]!.next_step).toMatch(/live job/)
    expect(cardOf(message.cards, "job_edit")).toMatchObject({
      live: true,
      before: JOB.description,
      after: DRAFT.description,
    })
    const res = await ctx.act(message.id, "apply")
    expect(res.json().card).toMatchObject({ status: "applied" })
    expect(ctx.postings.rows.get(job.id)).toMatchObject({
      description: DRAFT.description,
      salary_max: 12000,
      status: "published",
    })
  })

  it("won't overwrite a later edit, or leave a live job too short", async () => {
    const ctx = await setup({ draft: { description: "Too short.", left_out: [] } })
    const { job } = await ctx.jobWithApplicant()
    const improve: Call[][] = [[["improve_job", { job_id: job.id, instruction: "Shorter" }]]]
    const short = await ctx.say(improve)
    expect((await ctx.act(short.message.id, "apply")).json()).toEqual({ error: "cannot_publish" })

    const stale = await ctx.say(improve)
    await ctx.postings.store.update(ctx.companyId, job.id, { ...JOB, title: "Senior ICU Nurse" })
    const res = await ctx.act(stale.message.id, "apply")
    expect([res.statusCode, res.json()]).toEqual([409, { error: "job_changed" }])
    expect((await ctx.act(stale.message.id, "dismiss")).json().card.status).toBe("dismissed")
  })

  it("explains the daily limit", async () => {
    const ctx = await setup({ draft: "capped" })
    const { results, message } = await ctx.say(draftJob())
    expect(results[0]!.error).toMatch(/used today's job drafts/)
    expect(message.cards).toEqual([])
  })
})

describe("what Lynx is told about people", () => {
  it("shortens names as the search results do", () => {
    expect(shortName("Nia  van der Chen")).toBe("Nia C.")
    expect(shortName("Oli")).toBe("Oli")
    expect(shortName(null)).toBe("Candidate")
  })

  it("leaves out emails and phone numbers, and keeps dates and numbers", () => {
    expect(withoutContacts("Mail a.b+c@mail.co.uk or (050) 123-4567 8", null)).toBe(
      "Mail [email left out] or ([phone left out]"
    )
    const kept = "2021-06 - 2023-08, 2019 - 2023: cut costs by 1,250,000 AED for 12 clinics"
    expect(withoutContacts(kept, "Nia Chen")).toBe(kept)
  })

  it("cuts a long company description to what the AI service takes", () => {
    const company = { name: "Acme", status: "approved", country: null, about: "x".repeat(3000) }
    const context = recruiterContext({
      firstName: null,
      page: undefined,
      company: company as Parameters<typeof recruiterContext>[0]["company"],
    })
    expect(context.company!.about).toHaveLength(1000)
  })
})

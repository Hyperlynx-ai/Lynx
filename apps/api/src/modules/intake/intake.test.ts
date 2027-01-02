import { beforeAll, describe, expect, it, vi } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import { CvData } from "../../shared/cv.js"
import { MIN_POSTING, type IntakeAnswers } from "../../shared/intake.js"
import { memoryCustomers } from "../../testing/customers.js"
import { CANDIDATE, fakeAdmin, OTHER, SAMPLE, testAuth, usage } from "../../testing/helpers.js"
import { memoryIntakes } from "../../testing/intake.js"
import { AiError, type AiClient } from "../ai/client.js"
import type { CurrentCv } from "./store.js"

const STAFF = "99999999-9999-4999-8999-999999999999"
const ROLES = { [CANDIDATE]: "candidate", [OTHER]: "candidate", [STAFF]: "admin" }
const FORM = "/me/programmes/core-dubai/intake"
const file = (name: string, user = CANDIDATE) => ({
  path: `${user}/${name}.pdf`,
  fileName: "Profile.pdf",
  sizeBytes: 1234,
})
/** Without the address of their LinkedIn profile, which the PDF has. */
const CV: CvData = { ...SAMPLE, basics: { ...SAMPLE.basics, links: [] } }
const PROFILE = CvData.parse({
  ...SAMPLE,
  basics: {
    ...SAMPLE.basics,
    links: [{ label: "LinkedIn", url: "www.linkedin.com/in/asha-example" }],
  },
})
const NOTES = {
  jobs: [
    {
      ...{ title: "Accountant", company: "Sample Traders", location: "Pune" },
      ...{ start: "Jan 2023", end: "Present", scope: "Did the books", team: "", tools: "SAP" },
      results: "",
    },
  ],
  questions: [{ question: "Do you have ACCA?", why: "The posting asks for it" }],
}

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

async function setup({ withCv = true } = {}) {
  const customers = memoryCustomers()
  const place = await customers.store.createCustomer({
    ...{ programme_id: "core-dubai", source_id: customers.sources[0]!.id, name: "Asha Rao" },
    ...{ email: "asha@example.test", phone: "+91 90000 00001", payment_ref: null },
    ...{ paid_at: null, note: null, created_by: STAFF },
  })
  await customers.store.join(place.id, 1, CANDIDATE)
  const cvs = new Map<string, CurrentCv>()
  const cv = { cvId: "cv-1", versionId: "v-1", fileName: "My CV.pdf", data: CV }
  if (withCv) cvs.set(CANDIDATE, cv)
  const db = memoryIntakes(() => customers.customers, cvs)
  const ai = vi.fn(async (task: string) =>
    task === "cv_parse"
      ? { is_cv: true, cv: PROFILE, usage: usage(task) }
      : { ...NOTES, usage: usage(task) }
  )
  const app = await buildApp(readEnv({ NODE_ENV: "test", AI_SERVICE_URL: "http://ai.test" }), {
    verifyToken: auth.verifyToken,
    supabaseAdmin: fakeAdmin(ROLES),
    customerStore: customers.store,
    intakeStore: db.store,
    aiClient: { call: ai } as unknown as AiClient,
  })
  const call = async (
    method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
    url: string,
    payload?: object,
    who = CANDIDATE
  ) => {
    const res = await app.inject({
      method,
      url,
      headers: await auth.bearer(who),
      ...(payload ? { payload } : {}),
    })
    return { status: res.statusCode, body: res.json() }
  }
  const start = (mayContact = false) => call("POST", FORM, { processing: true, mayContact })
  /** A form with nothing missing. */
  async function fill() {
    await start()
    const { answers } = (await call("POST", `${FORM}/linkedin`, file("profile1"))).body.intake as {
      answers: IntakeAnswers
    }
    await call("PATCH", FORM, {
      about: {
        ...answers.about,
        ...{ nationality: "Indian", uaeStatus: "none", experienceYears: 4, noticeDays: 30 },
        weeklyHours: "3_to_5",
      },
      targets: answers.targets.map((t, i) => ({
        ...t,
        title: `Accountant ${i + 1}`,
        posting: "We need an accountant. ".repeat(MIN_POSTING / 20),
      })),
      goals: { ...answers.goals, targetPackage: "AED 12,000", startWithin: "3_months" },
    })
    const read = (await call("POST", `${FORM}/read`, {})).body.intake.answers as IntakeAnswers
    return call("PATCH", FORM, {
      jobs: read.jobs.map((j) => ({ ...j, results: "Closed the books in 3 days" })),
      questions: read.questions.map(({ id }) => ({ id, answer: "", skipped: true })),
    })
  }
  const send = () => call("POST", `${FORM}/submit`)
  return { app, db, ai, cvs, cv, call, start, fill, send, place: place.id }
}

describe("starting the form", () => {
  it("is for people with a place in the programme", async () => {
    const { call } = await setup()
    expect(await call("GET", FORM, undefined, OTHER)).toMatchObject({
      ...{ status: 404, body: { error: "not_joined" } },
    })
    expect((await call("GET", FORM, undefined, STAFF)).status).toBe(403)
    expect((await call("GET", FORM)).body).toEqual({ intake: null })
    expect((await call("PATCH", FORM, { mainTarget: 1 })).status).toBe(409)
  })

  it("needs the consent to processing and logs both choices once", async () => {
    const { call, db, start } = await setup()
    expect((await call("POST", FORM, { mayContact: true })).status).toBe(400)
    expect((await call("POST", FORM, { processing: false, mayContact: true })).status).toBe(400)
    expect(db.consents).toEqual([])

    const { body } = await start(true)
    expect(body.intake).toMatchObject({
      ...{ stage: "form", mayContact: true, deliveryAt: null, linkedin: null },
      cv: { id: "cv-1", fileName: "My CV.pdf" },
      // What we know already isn't asked again.
      answers: {
        about: { passportName: "Asha Rao", phone: "+91 90000 00001", city: "Pune, India" },
        targets: [{ title: "Backend Engineer" }, { title: "" }, { title: "" }],
      },
    })
    await start(false)
    expect(db.consents.map((c) => [c.kind, c.granted])).toEqual([
      ["programme_processing", true],
      ["offers_contact", true],
    ])
  })

  it("lets them change their mind about other offers, whenever", async () => {
    const { call, db, fill, send } = await setup()
    await fill()
    await send()
    const { body } = await call("PUT", `${FORM}/may-contact`, { mayContact: true })
    expect(body.intake.mayContact).toBe(true)
    await call("PUT", `${FORM}/may-contact`, { mayContact: true })
    expect(db.consents.filter((c) => c.kind === "offers_contact").map((c) => c.granted)).toEqual([
      ...[false, true],
    ])
  })
})

describe("the LinkedIn profile", () => {
  it("is read, and its address fills the empty field", async () => {
    const { call, start, db } = await setup()
    await start()
    const { body } = await call("POST", `${FORM}/linkedin`, file("profile1"))
    expect(body.intake).toMatchObject({
      linkedin: { fileName: "Profile.pdf", looksRight: true },
      answers: { about: { linkedinUrl: "www.linkedin.com/in/asha-example" } },
      toRead: true,
    })
    // A new file takes the old one's place.
    await call("POST", `${FORM}/linkedin`, file("profile2"))
    expect(db.removed).toEqual([file("profile1").path])
  })

  it("must be their own upload, and a profile", async () => {
    const { call, start, ai, db } = await setup()
    await start()
    const upload = (body: object) => call("POST", `${FORM}/linkedin`, body)
    expect((await upload(file("profile1", OTHER))).status).toBe(400)
    expect(ai).not.toHaveBeenCalled()

    ai.mockResolvedValueOnce({ is_cv: false, cv: PROFILE, usage: usage("cv_parse") })
    expect(await upload(file("profile1"))).toMatchObject({
      ...{ status: 422, body: { error: "not_a_profile" } },
    })
    ai.mockRejectedValueOnce(new AiError("failed", "no answer"))
    expect((await upload(file("profile2"))).status).toBe(502)
    // Files nobody can find again aren't kept.
    expect(db.removed).toEqual([file("profile1").path, file("profile2").path])
  })
})

describe("Lynx's reading", () => {
  it("sends no names, contact details, nationality or pay to the model", async () => {
    const { ai, fill } = await setup()
    await fill()
    const [, path, sent] = ai.mock.calls.find(([task]) => task === "intake_read")! as unknown as [
      string,
      string,
      object,
    ]
    expect(path).toBe("/v1/intake/read")
    expect(Object.keys(sent)).toEqual(["cv", "linkedin", "targets"])
    expect(sent).toMatchObject({
      cv: { basics: { name: null, email: null, phone: null, links: [] } },
      linkedin: { basics: { name: null, email: null, phone: null, links: [] } },
    })
    const text = JSON.stringify(sent)
    for (const secret of ["Asha Rao", "90000 00001", "AED 12,000", "nationality"]) {
      expect(text).not.toContain(secret)
    }
  })

  it("runs once for the same documents, and again after a new CV", async () => {
    const { ai, fill, call, cvs, cv } = await setup()
    await fill()
    const reads = () => ai.mock.calls.filter(([task]) => task === "intake_read").length
    await call("POST", `${FORM}/read`, {})
    expect(reads()).toBe(1)
    cvs.set(CANDIDATE, { ...cv, versionId: "v-2" })
    expect((await call("GET", FORM)).body.intake).toMatchObject({
      ...{ toRead: true, missing: [{ step: "jobs", field: "read" }] },
    })
    const { body } = await call("POST", `${FORM}/read`, {})
    expect(reads()).toBe(2)
    expect(body.intake.answers.jobs).toMatchObject([{ results: "Closed the books in 3 days" }])
    expect(body.intake.missing).toEqual([])
  })

  it("can be done without when it doesn't work", async () => {
    const { ai, call, start } = await setup()
    await start()
    expect((await call("POST", `${FORM}/read`, {})).body.error).toBe("documents_missing")
    await call("POST", `${FORM}/linkedin`, file("profile1"))
    expect((await call("POST", `${FORM}/read`, {})).body.error).toBe("targets_missing")
    await call("PATCH", FORM, {
      targets: [0, 1, 2].map(() => ({
        ...{ title: "Accountant", company: "", link: "", posting: "A job", fit: "" },
      })),
    })
    ai.mockRejectedValueOnce(new AiError("capped", "no calls left"))
    expect(await call("POST", `${FORM}/read`, {})).toMatchObject({
      ...{ status: 429, body: { error: "daily_limit" } },
    })
    const { body } = await call("POST", `${FORM}/read`, { withoutLynx: true })
    expect(body.intake.answers.jobs).toHaveLength(SAMPLE.experience.length)
    expect(body.intake.answers.jobs[0].title).toBe(SAMPLE.experience[0]!.title)
    expect(body.intake.toRead).toBe(false)
  })
})

describe("sending the form", () => {
  it("says what is missing, and starts nothing", async () => {
    const { send, start } = await setup({ withCv: false })
    await start()
    const { status, body } = await send()
    expect(status).toBe(422)
    expect(body.error).toBe("incomplete")
    expect(body.missing[0]).toEqual({ step: "documents", field: "cv", text: "Your CV" })
  })

  it("starts the 14 days and closes the form", async () => {
    const { send, fill, call, db, place } = await setup()
    expect((await fill()).body.intake.missing).toEqual([])
    const { body } = await send()
    expect(body.intake).toMatchObject({ stage: "working", missing: [] })
    const { submittedAt, deliveryAt } = body.intake
    expect(Date.parse(deliveryAt) - Date.parse(submittedAt)).toBe(14 * 86_400_000)
    // The CV of that day, whatever they edit later.
    expect(db.forms.get(place)!.cv_data).toEqual(CV)
    expect((await call("PATCH", FORM, { mainTarget: 1 })).body.error).toBe("already_sent")
    expect((await call("POST", `${FORM}/linkedin`, file("profile3"))).status).toBe(409)
    expect((await send()).status).toBe(409)
  })
})

describe("the team", () => {
  it("reads the form, and asks: the clock stops until the answer", async () => {
    const { call, fill, send, place, db } = await setup()
    const admin = (method: "GET" | "POST" | "DELETE", path: string, body?: object) =>
      call(method, `/admin/customers/${place}/${path}`, body, STAFF)
    await fill()
    const ask = () => admin("POST", "questions", { question: "Which year did you finish?" })
    expect((await ask()).body.error).toBe("form_not_sent")
    await send()
    expect((await admin("GET", "intake")).body).toMatchObject({
      customer: { name: "Asha Rao", email: "asha@example.test" },
      intake: { stage: "working", answers: { about: { nationality: "Indian" } } },
      cv: { basics: { name: SAMPLE.basics.name } },
      linkedinUrl: expect.stringContaining("token"),
    })

    expect((await ask()).status).toBe(200)
    expect(db.notified).toEqual([CANDIDATE])
    const { body } = await call("GET", FORM)
    expect(body.intake.stage).toBe("waiting")
    const { id } = body.intake.questions[0]
    const answer = (who: string) =>
      call("POST", `${FORM}/questions/${id}`, { answer: "In 2022" }, who)
    expect((await answer(OTHER)).status).toBe(404)
    expect((await answer(CANDIDATE)).body.intake).toMatchObject({
      ...{ stage: "working", questions: [{ answer: "In 2022" }] },
    })
    expect((await answer(CANDIDATE)).body.error).toBe("question_closed")
    expect((await admin("DELETE", `questions/${id}`)).body.error).toBe("question_closed")
  })

  it("takes a question back, and gives the form back", async () => {
    const { call, fill, send, place } = await setup()
    await fill()
    await send()
    const url = `/admin/customers/${place}`
    await call("POST", `${url}/questions`, { question: "Which year?" }, STAFF)
    const { questions } = (await call("GET", FORM)).body.intake
    expect(
      (await call("DELETE", `${url}/questions/${questions[0].id}`, undefined, STAFF)).status
    ).toBe(200)
    const before = (await call("GET", FORM)).body.intake
    expect(before).toMatchObject({ stage: "working", questions: [] })

    expect((await call("POST", `${url}/reopen`, undefined, STAFF)).status).toBe(200)
    expect((await call("POST", `${url}/reopen`, undefined, STAFF)).status).toBe(409)
    expect((await call("PATCH", FORM, { mainTarget: 2 })).body.intake.stage).toBe("form")
    expect((await send()).body.intake).toMatchObject({
      ...{ stage: "working", answers: { mainTarget: 2 } },
    })
  })

  it("is the only one that can", async () => {
    const { call, place } = await setup()
    const url = `/admin/customers/${place}`
    expect((await call("GET", `${url}/intake`)).status).toBe(403)
    expect((await call("POST", `${url}/questions`, { question: "Hello?" })).status).toBe(403)
    expect((await call("POST", `${url}/reopen`)).status).toBe(403)
  })
})

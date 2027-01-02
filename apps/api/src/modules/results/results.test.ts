import { readFileSync } from "node:fs"
import { join } from "node:path"

import { beforeAll, describe, expect, it } from "vitest"

import { buildApp } from "../../create-app.js"
import { readEnv } from "../../env.js"
import { newAnswers } from "../../shared/intake.js"
import { CANDIDATE, fakeAdmin, SAMPLE, testAuth } from "../../testing/helpers.js"
import { memoryIntakes } from "../../testing/intake.js"
import type { ResultStore, StateRow, VersionRow } from "./store.js"

const STAFF = "99999999-9999-4999-8999-999999999999"
const PLACE = "11111111-1111-4111-8111-111111111111"
const NOBODY = "22222222-2222-4222-8222-222222222222"
const URL = `/admin/customers/${PLACE}/results`
const sample = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../../../../../packages/shared/fixtures/results-sample.json"),
    "utf8"
  )
)

let auth: Awaited<ReturnType<typeof testAuth>>
beforeAll(async () => {
  auth = await testAuth()
})

const version = (id: string, data: unknown, open_checks = 0): VersionRow => ({
  ...{ id, version: 2, data, open_checks, checks: sample.checks },
  created_at: "2027-01-03T01:00:00Z",
})

async function setup() {
  const intakes = memoryIntakes()
  await intakes.store.start(
    {
      ...{ enrolment_id: PLACE, user_id: CANDIDATE, may_contact: false },
      answers: {
        ...newAnswers({ titles: ["Accountant", "Senior Accountant ", ""] }),
        mainTarget: 1,
      },
    },
    []
  )
  // In no particular order, as a database gives them.
  const states: StateRow[] = [
    { kind: "roadmap", target: 0, state: "failed", version_id: null },
    { kind: "cv", target: 2, state: "due", version_id: "v-old" },
    { kind: "linkedin", target: 0, state: "ready", version_id: "v-li" },
    { kind: "cv", target: 1, state: "ready", version_id: "v-cv" },
    { kind: "cv", target: 3, state: "due", version_id: null },
  ]
  const cv = { cv: SAMPLE, missing: sample.missing }
  const versions = [version("v-cv", cv, 1), version("v-old", cv), version("v-li", sample.linkedin)]
  const asked: unknown[] = []
  const store: ResultStore = {
    states: async (id) => (id === PLACE ? states : []),
    summaries: async (ids) => versions.filter((v) => ids.includes(v.id)),
    version: async (id) => versions.find((v) => v.id === id) ?? null,
    async again(...wanted) {
      asked.push(wanted)
      return wanted[1] !== "cv"
    },
  }
  const app = await buildApp(readEnv({ NODE_ENV: "test" }), {
    verifyToken: auth.verifyToken,
    supabaseAdmin: fakeAdmin({ [CANDIDATE]: "candidate", [STAFF]: "admin" }),
    intakeStore: intakes.store,
    resultStore: store,
  })
  const call = async (method: "GET" | "POST", url: string, who = STAFF) => {
    const res = await app.inject({ method, url, headers: await auth.bearer(who) })
    return { status: res.statusCode, body: res.json() }
  }
  return { call, asked }
}

describe("a customer's drafts", () => {
  it("are listed in the order the customer gets them, with the job each is for", async () => {
    const { call } = await setup()
    const { body } = await call("GET", URL)
    expect(
      body.results.map((r: { item: string; role: string; state: string }) => [
        ...[r.item, r.role, r.state],
      ])
    ).toEqual([
      ["cv-1", "Accountant", "ready"],
      ["cv-2", "Senior Accountant", "due"],
      ["cv-3", "", "due"],
      ["linkedin", "Senior Accountant", "ready"],
      ["roadmap", "Senior Accountant", "failed"],
    ])
    expect(body.results[0].draft).toEqual({
      ...{ version: 2, openChecks: 1, writtenAt: "2027-01-03T01:00:00Z" },
    })
    expect(body.results[4].draft).toBeNull()
    expect((await call("GET", `/admin/customers/${NOBODY}/results`)).body).toEqual({ results: [] })
  })

  it("open one by one, each with the sources of its sentences", async () => {
    const { call } = await setup()
    const cv = (await call("GET", `${URL}/cv-1`)).body
    expect(cv).toMatchObject({ cv: { missing: sample.missing }, linkedin: null, roadmap: null })
    expect(cv.checks).toEqual(sample.checks)
    const linkedin = (await call("GET", `${URL}/linkedin`)).body
    expect(linkedin).toMatchObject({ cv: null, linkedin: sample.linkedin })
    // Not written yet: the page can still say so.
    expect((await call("GET", `${URL}/roadmap`)).body).toMatchObject({
      ...{ result: { state: "failed", draft: null }, roadmap: null, checks: [] },
    })
    expect((await call("GET", `${URL}/cv-4`)).status).toBe(400)
    expect((await call("GET", `/admin/customers/${NOBODY}/results/cv-1`)).status).toBe(404)
  })

  it("can be asked for again", async () => {
    const { call, asked } = await setup()
    expect((await call("POST", `${URL}/roadmap/again`)).body).toEqual({ ok: true })
    expect(await call("POST", `${URL}/cv-2/again`)).toMatchObject({
      ...{ status: 409, body: { error: "draft_not_ready" } },
    })
    expect(asked).toEqual([
      [PLACE, "roadmap", 0],
      [PLACE, "cv", 2],
    ])
  })

  it("are only for the team", async () => {
    const { call, asked } = await setup()
    for (const url of [URL, `${URL}/cv-1`]) {
      expect((await call("GET", url, CANDIDATE)).status).toBe(403)
    }
    expect((await call("POST", `${URL}/roadmap/again`, CANDIDATE)).status).toBe(403)
    expect(asked).toEqual([])
  })
})

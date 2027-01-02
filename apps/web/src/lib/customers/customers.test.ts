import { toCells } from "@lynx/shared/customers"
import { describe, expect, it } from "vitest"

import { isRobot } from "./came-from"
import { linksCsv } from "./links-csv"
import { readListFile } from "./read-file"

describe("linksCsv", () => {
  it("keeps names in any script, quotes what needs it, and runs no formulas", () => {
    const csv = linksCsv([
      {
        name: "आशा राव",
        email: "asha@example.test",
        phone: "+919876543210",
        link: "https://x.test/1",
      },
      { name: '=HYPERLINK("x")', email: null, phone: null, link: null },
      { name: "Roy, Ben", email: "-ben@example.test", phone: null, link: null },
    ])
    expect(csv.split("\r\n")).toEqual([
      "\uFEFFName,Email,Phone,Personal link",
      "आशा राव,asha@example.test,+919876543210,https://x.test/1",
      `"'=HYPERLINK(""x"")",,,`,
      `"Roy, Ben",'-ben@example.test,,`,
      "",
    ])
  })
})

describe("readListFile", () => {
  it("reads a CSV file with commas and line breaks inside quotes", async () => {
    const file = new File(
      ['\uFEFFEmail,Name\na@example.test,"Rao, Asha"\n\nb@example.test,"B\nRoy"'],
      "list.csv"
    )
    expect(await readListFile(file)).toEqual([
      {
        name: "list.csv",
        rows: [
          ["Email", "Name"],
          ["a@example.test", "Rao, Asha"],
          [""],
          ["b@example.test", "B\nRoy"],
        ],
      },
    ])
  })

  it("finds the separator itself, and refuses other kinds of file", async () => {
    const [sheet] = await readListFile(new File(["Email;Name\na@example.test;Asha"], "list.csv"))
    expect(sheet!.rows[1]).toEqual(["a@example.test", "Asha"])
    await expect(readListFile(new File(["x"], "list.pdf"))).rejects.toThrow("unsupported")
  })

  it("keeps the time a date shows", () => {
    expect(toCells([new Date("2026-12-31T23:30:00Z"), 919876543210, true, undefined])).toEqual([
      ...["2026-12-31T23:30:00", 919876543210, true, null],
    ])
  })
})

describe("isRobot", () => {
  it("doesn't count link previews as visits", () => {
    expect(isRobot("WhatsApp/2.24.1 A")).toBe(true)
    expect(isRobot("facebookexternalhit/1.1")).toBe(true)
    expect(isRobot(null)).toBe(true)
    expect(
      isRobot(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Instagram 350.0 Mobile/15E148"
      )
    ).toBe(false)
  })
})

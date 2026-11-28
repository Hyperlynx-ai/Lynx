import { describe, expect, it } from "vitest"

import { parseDescription } from "./job-description"

describe("parseDescription", () => {
  it("reads paragraphs, headings and bullet lists", () => {
    const text = [
      "You'll turn shipment data",
      "into weekly reports.",
      "",
      "What you'll do:",
      "- Build dashboards",
      "• Talk to managers",
      "",
      "Salary: AED 8,000 a month, paid on the last working day of each month and reviewed yearly.",
    ].join("\n")
    expect(parseDescription(text)).toEqual([
      { kind: "paragraph", text: "You'll turn shipment data into weekly reports." },
      { kind: "heading", text: "What you'll do" },
      { kind: "list", items: ["Build dashboards", "Talk to managers"] },
      {
        kind: "paragraph",
        text: "Salary: AED 8,000 a month, paid on the last working day of each month and reviewed yearly.",
      },
    ])
  })

  it("treats markup as text", () => {
    expect(parseDescription("<script>alert(1)</script>")).toEqual([
      { kind: "paragraph", text: "<script>alert(1)</script>" },
    ])
  })
})

import { describe, expect, it } from "vitest"

import { toBackground } from "./background.js"

const profile = {
  target_roles: ["Data Analyst", " ", "Data Analyst"],
  countries: ["AE", "NL"],
  experience_level: "fresher",
  education_level: "bachelors",
  pathways: ["job"],
}

const cv = {
  basics: {
    name: "Test Person",
    email: "test@example.test",
    phone: "+91 00000 00000",
    location: "Pune, India",
    links: [{ url: "https://example.test/me" }],
    headline: "Aspiring data analyst",
    summary: "  Final-year student who likes dashboards.  ",
  },
  experience: [
    {
      title: "Analytics Intern",
      company: "Example Retail",
      location: "Mumbai",
      start: "2025-06",
      end: "2025-08",
      highlights: ["Built a Power BI dashboard", ""],
    },
  ],
  education: [{ degree: "B.Tech", field: "Computer Science", institution: "Example Institute" }],
  projects: [{ name: "Delivery delays", technologies: ["Python", "SQL"], url: "https://x.test" }],
  skills: [{ name: "Tools", skills: ["SQL", "Power BI"] }],
  certifications: [{ name: "Example SQL Certificate", issuer: "Example" }],
  achievements: ["Top 5% in a datathon"],
}

describe("toBackground", () => {
  it("keeps what the questions need and leaves out name, contacts, links and location", () => {
    const bg = toBackground(profile, cv, ["Wants to move to Dubai"])
    expect(bg.target_roles).toEqual(["Data Analyst"])
    expect(bg.summary).toBe("Final-year student who likes dashboards.")
    // CV skills first, then project technologies, without repeats.
    expect(bg.skills).toEqual(["SQL", "Power BI", "Python"])
    expect(bg.experience).toEqual([
      {
        title: "Analytics Intern",
        company: "Example Retail",
        start: "2025-06",
        end: "2025-08",
        highlights: ["Built a Power BI dashboard"],
      },
    ])
    expect(bg.projects).toEqual([
      { name: "Delivery delays", technologies: ["Python", "SQL"], highlights: [] },
    ])
    expect(bg.certifications).toEqual(["Example SQL Certificate"])
    expect(bg.facts).toEqual(["Wants to move to Dubai"])
    const sent = JSON.stringify(bg)
    for (const secret of ["Test Person", "test@example.test", "+91", "Pune", "Mumbai", "x.test"]) {
      expect(sent).not.toContain(secret)
    }
  })

  it("works with no profile and no CV", () => {
    const bg = toBackground(null, null, [])
    expect(bg.skills).toEqual([])
    expect(bg.experience_level).toBeNull()
    expect(bg.experience).toEqual([])
  })

  it("cuts long lists to the planner's limits", () => {
    const many = Array.from({ length: 80 }, (_, n) => `Skill ${n}`)
    const bg = toBackground(null, { skills: [{ skills: many }] }, [])
    expect(bg.skills).toHaveLength(60)
  })
})

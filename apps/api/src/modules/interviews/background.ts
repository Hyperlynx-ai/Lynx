/**
 * What Lynx's interview planner learns about the candidate (chunk 5.3): the
 * onboarding answers, their matching CV and what Lynx knows. Never their
 * name, email, phone, links or location (policy PRIV-01: only what the
 * questions need). The shape is services/ai's `Background`
 * (lynx_ai/interview_plan.py); lists are cut to its limits here.
 */

export type CandidateProfile = {
  target_roles: string[] | null
  countries: string[] | null
  experience_level: string | null
  education_level: string | null
  pathways: string[] | null
}

/** Lynx's facts about the candidate that help choose questions. */
export const PLAN_FACT_CATEGORIES = [
  "summary",
  "experience",
  "education",
  "skill",
  "project",
  "certification",
  "achievement",
  "goal",
  "preference",
] as const

type Json = Record<string, unknown>

export type Background = {
  target_roles: string[]
  countries: string[]
  experience_level: string | null
  education_level: string | null
  pathways: string[]
  headline: string | null
  summary: string | null
  skills: string[]
  experience: {
    title: string | null
    company: string | null
    start: string | null
    end: string | null
    highlights: string[]
  }[]
  education: {
    degree: string | null
    field: string | null
    institution: string | null
    end: string | null
  }[]
  projects: { name: string | null; technologies: string[]; highlights: string[] }[]
  achievements: string[]
  certifications: string[]
  facts: string[]
}

const obj = (v: unknown): Json =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {}
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** A trimmed string cut to `max`, or null. */
function text(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null
  const t = v.trim()
  return t ? t.slice(0, max) : null
}

/** Unique non-empty strings, each cut to `max`, at most `count`. */
function texts(v: unknown, count: number, max = 200): string[] {
  const out: string[] = []
  for (const item of list(v)) {
    const t = text(item, max)
    if (t && !out.includes(t)) out.push(t)
    if (out.length === count) break
  }
  return out
}

export function toBackground(
  profile: CandidateProfile | null,
  cv: Json | null,
  facts: string[]
): Background {
  const data = obj(cv)
  const basics = obj(data.basics)
  const skills = texts(
    [
      ...list(data.skills).flatMap((group) => list(obj(group).skills)),
      ...list(data.projects).flatMap((project) => list(obj(project).technologies)),
    ],
    60,
    80
  )
  return {
    target_roles: texts(profile?.target_roles, 10, 120),
    countries: texts(profile?.countries, 30, 60),
    experience_level: text(profile?.experience_level, 40),
    education_level: text(profile?.education_level, 40),
    pathways: texts(profile?.pathways, 10, 60),
    headline: text(basics.headline, 300),
    summary: text(basics.summary, 1500),
    skills,
    experience: list(data.experience)
      .map(obj)
      .slice(0, 8)
      .map((e) => ({
        title: text(e.title, 200),
        company: text(e.company, 200),
        start: text(e.start, 40),
        end: text(e.end, 40),
        highlights: texts(e.highlights, 5, 300),
      })),
    education: list(data.education)
      .map(obj)
      .slice(0, 5)
      .map((e) => ({
        degree: text(e.degree, 200),
        field: text(e.field, 200),
        institution: text(e.institution, 200),
        end: text(e.end, 40),
      })),
    projects: list(data.projects)
      .map(obj)
      .slice(0, 6)
      .map((p) => ({
        name: text(p.name, 200),
        technologies: texts(p.technologies, 12, 80),
        highlights: texts(p.highlights, 3, 300),
      })),
    achievements: texts(data.achievements, 8, 300),
    certifications: texts(
      list(data.certifications).map((c) => obj(c).name),
      10,
      200
    ),
    facts: texts(facts, 20, 300),
  }
}

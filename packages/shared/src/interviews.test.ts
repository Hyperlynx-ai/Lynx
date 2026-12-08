import { describe, expect, it } from "vitest"

import {
  INTERVIEW_TRACKS,
  InterviewSharingInput,
  StartInterviewInput,
  integritySummary,
  isProctored,
  isRecorded,
  overallScore,
  RECORDING_MAX_BYTES,
  recordingKeptUntil,
  RecordingUploadInput,
  SCORE_SKILLS,
  Scorecard,
  ProctoringReport,
  recruiterIntegrity,
  VERIFIED_MIN_SCORE,
  verificationHold,
  verifiedUntil,
} from "./interviews"

const NOW = Date.parse("2026-12-07T12:00:00Z")
const verification = {
  kind: "verification",
  status: "completed",
  score: 72,
  endedAt: "2026-12-01T10:00:00Z",
}

describe("scorecard", () => {
  it("scores five skills on every track, communication first", () => {
    for (const track of Object.keys(INTERVIEW_TRACKS) as (keyof typeof SCORE_SKILLS)[]) {
      const skills = Object.keys(SCORE_SKILLS[track])
      expect(skills).toHaveLength(5)
      expect(skills[0]).toBe("communication")
    }
  })

  it("turns the skill average into a score out of 100", () => {
    expect(overallScore([{ score: 3 }, { score: 4 }])).toBe(70)
    expect(overallScore([{ score: 5 }, { score: 5 }, { score: 4 }])).toBe(93)
    expect(overallScore([{ score: 1 }])).toBe(20)
    expect(overallScore([])).toBe(0)
  })

  it("refuses a scorecard with a skill score outside 1 to 5", () => {
    const card = {
      overall: 70,
      skills: [{ skill: "communication", score: 6, evidence: null, note: "Clear." }],
      strengths: [],
      improvements: [],
      questions: [],
      model: "test",
      rubric: "2026-12-07",
    }
    expect(Scorecard.safeParse(card).success).toBe(false)
    card.skills[0]!.score = 4
    expect(Scorecard.safeParse(card).success).toBe(true)
  })
})

describe("Lynx Verified", () => {
  it("needs a completed verification interview at the minimum score", () => {
    expect(verifiedUntil(verification, NOW)?.toISOString()).toBe("2027-12-01T10:00:00.000Z")
    expect(verifiedUntil({ ...verification, score: VERIFIED_MIN_SCORE - 1 }, NOW)).toBeNull()
    expect(verifiedUntil({ ...verification, score: null }, NOW)).toBeNull()
    expect(verifiedUntil({ ...verification, kind: "practice" }, NOW)).toBeNull()
    expect(verifiedUntil({ ...verification, status: "abandoned" }, NOW)).toBeNull()
  })

  it("lasts 12 months", () => {
    expect(verifiedUntil({ ...verification, endedAt: "2025-12-01T10:00:00Z" }, NOW)).toBeNull()
  })

  it("waits for a review of proctoring flags, and never comes from upheld ones (5.6)", () => {
    const flagged = { ...verification, integrity: "needs_review" }
    expect(verifiedUntil(flagged, NOW)).toBeNull()
    expect(verifiedUntil({ ...flagged, integrityReview: "cleared" }, NOW)).not.toBeNull()
    expect(verifiedUntil({ ...flagged, integrityReview: "upheld" }, NOW)).toBeNull()
    expect(verifiedUntil({ ...verification, integrity: "minor" }, NOW)).not.toBeNull()
    expect(verifiedUntil({ ...verification, integrity: null }, NOW)).not.toBeNull()
  })
})

describe("recordings (5.5)", () => {
  it("records verification interviews only, for now", () => {
    expect(isRecorded("verification")).toBe(true)
    expect(isRecorded("job")).toBe(true)
    expect(isRecorded("practice")).toBe(false)
  })

  it("keeps a recording for 30 days", () => {
    expect(recordingKeptUntil("2026-12-08T10:00:00Z").toISOString()).toBe(
      "2027-01-07T10:00:00.000Z"
    )
  })

  it("asks for at least one sharing choice", () => {
    expect(InterviewSharingInput.safeParse({}).success).toBe(false)
    expect(InterviewSharingInput.safeParse({ shareRecording: true }).success).toBe(true)
  })

  it("refuses uploads over the limit", () => {
    const ok = { mediaType: "video/webm", bytes: RECORDING_MAX_BYTES }
    expect(RecordingUploadInput.safeParse(ok).success).toBe(true)
    expect(RecordingUploadInput.safeParse({ ...ok, bytes: RECORDING_MAX_BYTES + 1 }).success).toBe(
      false
    )
    expect(RecordingUploadInput.safeParse({ ...ok, mediaType: "video/quicktime" }).success).toBe(
      false
    )
  })
})

describe("proctoring (5.6)", () => {
  const camera = ["face", "phone", "tab", "fullscreen"]
  const flag = (kind: string, durationS: number) => ({ kind, durationS })

  it("proctors verification interviews only", () => {
    expect(isProctored("verification")).toBe(true)
    expect(isProctored("job")).toBe(true)
    expect(isProctored("practice")).toBe(false)
  })

  it("is clear without flags, minor for a few short ones", () => {
    expect(integritySummary(camera, [])).toBe("clear")
    expect(
      integritySummary(camera, [
        flag("looking_away", 12),
        flag("no_face", 6),
        flag("tab_hidden", 4),
      ])
    ).toBe("minor")
    expect(integritySummary(camera, [flag("fullscreen_exit", 300)])).toBe("minor")
  })

  it("needs review for another person, a phone, or flags that add up", () => {
    expect(integritySummary(camera, [flag("several_faces", 3)])).toBe("needs_review")
    expect(integritySummary(camera, [flag("phone", 2)])).toBe("needs_review")
    expect(integritySummary(camera, [flag("no_face", 40), flag("camera_off", 20)])).toBe(
      "needs_review"
    )
    expect(integritySummary(camera, [flag("looking_away", 120)])).toBe("needs_review")
    expect(integritySummary(camera, [flag("tab_hidden", 30)])).toBe("needs_review")
    expect(
      integritySummary(camera, [
        flag("tab_hidden", 2),
        flag("tab_hidden", 2),
        flag("tab_hidden", 2),
      ])
    ).toBe("needs_review")
    expect(
      integritySummary(
        camera,
        Array.from({ length: 5 }, () => flag("focus_lost", 5))
      )
    ).toBe("needs_review")
  })

  it("needs review when the browser couldn't watch the camera, or never started", () => {
    expect(integritySummary(["tab", "fullscreen"], [])).toBe("needs_review")
    expect(integritySummary(null, [])).toBe("needs_review")
  })

  it("holds the badge until a person reviews it", () => {
    expect(verificationHold({ integrity: "needs_review" })).toBe("under_review")
    expect(verificationHold({ integrity: "needs_review", integrityReview: "cleared" })).toBeNull()
    expect(verificationHold({ integrity: "needs_review", integrityReview: "upheld" })).toBe(
      "upheld"
    )
    expect(verificationHold({ integrity: "clear" })).toBeNull()
  })

  it("shows recruiters the summary, never the flags", () => {
    expect(recruiterIntegrity({ integrity: "clear" })).toBe("clear")
    expect(recruiterIntegrity({ integrity: "minor" })).toBe("minor")
    expect(recruiterIntegrity({ integrity: "needs_review" })).toBe("under_review")
    expect(recruiterIntegrity({ integrity: "needs_review", integrityReview: "cleared" })).toBe(
      "cleared"
    )
    expect(recruiterIntegrity({ integrity: null })).toBeNull()
  })

  it("takes a few flagged moments at a time", () => {
    const event = { kind: "phone", at: 95, durationS: 4, snapshot: "/9j/4AAQ" }
    expect(ProctoringReport.safeParse({ events: [event] }).success).toBe(true)
    expect(ProctoringReport.safeParse({ events: [] }).success).toBe(false)
    expect(ProctoringReport.safeParse({ events: [{ ...event, kind: "sneezed" }] }).success).toBe(
      false
    )
    expect(
      ProctoringReport.safeParse({ events: [{ ...event, snapshot: "a".repeat(200_000) }] }).success
    ).toBe(false)
  })
})

describe("job interviews (5.7)", () => {
  const job = "7c0f3a52-3f2b-4c1e-9a55-2f7b5d1e9c11"
  const start = (input: Record<string, unknown>) =>
    StartInterviewInput.safeParse({ consent: true, ...input }).success

  it("names the job for the job track, and only there", () => {
    expect(start({ kind: "practice", track: "job", jobId: job })).toBe(true)
    expect(start({ kind: "job", track: "job", jobId: job })).toBe(true)
    expect(start({ kind: "practice", track: "job" })).toBe(false)
    expect(start({ kind: "practice", track: "technical", jobId: job })).toBe(false)
  })

  it("keeps job interviews on the job track and verification off it", () => {
    expect(start({ kind: "job", track: "technical" })).toBe(false)
    expect(start({ kind: "verification", track: "job", jobId: job })).toBe(false)
    expect(start({ kind: "verification", track: "technical" })).toBe(true)
  })

  it("never gives the badge", () => {
    expect(verifiedUntil({ ...verification, kind: "job", score: 90 }, NOW)).toBeNull()
  })
})

import { describe, expect, it } from "vitest"

import {
  INTERVIEW_TRACKS,
  InterviewSharingInput,
  isRecorded,
  overallScore,
  RECORDING_MAX_BYTES,
  recordingKeptUntil,
  RecordingUploadInput,
  SCORE_SKILLS,
  Scorecard,
  VERIFIED_MIN_SCORE,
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
})

describe("recordings (5.5)", () => {
  it("records verification interviews only, for now", () => {
    expect(isRecorded("verification")).toBe(true)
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

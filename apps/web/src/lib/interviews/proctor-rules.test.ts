import { describe, expect, it } from "vitest"

import { AFTERWARDS_MS, FlagTracker, type Moment, turnedAway } from "./proctor-rules"

function tracker() {
  const moments: Moment[] = []
  const confirmed: string[] = []
  const t = new FlagTracker(0, {
    confirmed: (kind) => confirmed.push(kind),
    ended: (m) => moments.push(m),
  })
  return { t, moments, confirmed }
}

/** Feeds `holds` for `kind` every second from `from` to `to` (seconds). */
function hold(
  t: FlagTracker,
  kind: Parameters<FlagTracker["update"]>[0],
  from: number,
  to: number
) {
  for (let s = from; s <= to; s++) t.update(kind, true, s * 1000)
  t.update(kind, false, (to + 1) * 1000)
}

describe("flagging moments (5.6)", () => {
  it("flags a condition only once it lasts long enough", () => {
    const { t, moments, confirmed } = tracker()
    hold(t, "no_face", 10, 13) // 4 s: under the 5 s it needs
    expect(moments).toEqual([])
    hold(t, "no_face", 20, 27) // 8 s
    expect(confirmed).toEqual(["no_face"])
    expect(moments).toEqual([{ kind: "no_face", at: 20, durationS: 8 }])
  })

  it("flags another person after 3 seconds and a phone after two checks", () => {
    const { t, moments } = tracker()
    hold(t, "several_faces", 5, 8)
    t.update("phone", true, 30_000)
    t.update("phone", true, 32_000)
    t.update("phone", false, 34_000)
    expect(moments.map((m) => m.kind)).toEqual(["several_faces", "phone"])
  })

  it("still counts a hidden tab whose timers never ran", () => {
    const { t, moments, confirmed } = tracker()
    t.update("tab_hidden", true, 60_000)
    t.update("tab_hidden", false, 75_000)
    expect(confirmed).toEqual([])
    expect(moments).toEqual([{ kind: "tab_hidden", at: 60, durationS: 15 }])
    t.update("tab_hidden", true, 80_000)
    t.update("tab_hidden", false, 81_000) // 1 s: too short
    expect(moments).toHaveLength(1)
  })

  it("tells the candidate the most important flag, and about the tab once they're back", () => {
    const { t } = tracker()
    for (let s = 0; s <= 8; s++) {
      t.update("looking_away", true, s * 1000)
      if (s >= 2) t.update("phone", true, s * 1000)
    }
    expect(t.notice(8000)).toBe("phone")
    t.update("phone", false, 9000)
    t.update("looking_away", false, 9000)
    expect(t.notice(9000)).toBeNull()

    t.update("tab_hidden", true, 20_000)
    t.update("tab_hidden", false, 30_000)
    expect(t.notice(31_000)).toBe("tab_hidden")
    expect(t.notice(30_000 + AFTERWARDS_MS)).toBeNull()
  })

  it("ends what's still going on when the interview ends", () => {
    const { t, moments } = tracker()
    for (let s = 100; s <= 110; s++) t.update("camera_off", true, s * 1000)
    t.stop(112_000)
    expect(moments).toEqual([{ kind: "camera_off", at: 100, durationS: 12 }])
  })
})

describe("turned away", () => {
  const eyes = [
    { x: 0.4, y: 0.4 },
    { x: 0.6, y: 0.4 },
  ]
  it("is false facing the camera and true with the head turned", () => {
    expect(turnedAway([...eyes, { x: 0.5, y: 0.5 }])).toBe(false)
    expect(turnedAway([...eyes, { x: 0.55, y: 0.5 }])).toBe(false)
    expect(turnedAway([...eyes, { x: 0.63, y: 0.5 }])).toBe(true)
    expect(turnedAway([...eyes, { x: 0.37, y: 0.5 }])).toBe(true)
    expect(turnedAway([])).toBe(false)
  })
})

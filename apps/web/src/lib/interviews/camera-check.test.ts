import { describe, expect, it } from "vitest"

import {
  edgeVariance,
  judgeFraming,
  judgeLighting,
  judgeSharpness,
  meanBrightness,
  SAMPLE_HEIGHT,
  SAMPLE_WIDTH,
  steady,
  toGray,
} from "./camera-check"

const W = SAMPLE_WIDTH
const H = SAMPLE_HEIGHT

/** A frame of RGBA bytes where every pixel is `value`. */
function flat(value: number) {
  return new Uint8ClampedArray(W * H * 4).fill(value)
}

/** A black-and-white checkerboard: lots of sharp edges. */
function checkerboard(size = 3) {
  const rgba = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const v = (Math.floor(x / size) + Math.floor(y / size)) % 2 ? 230 : 25
      rgba.set([v, v, v, 255], (y * W + x) * 4)
    }
  }
  return rgba
}

describe("lighting", () => {
  it("reads brightness from RGBA and judges it", () => {
    expect(meanBrightness(toGray(flat(128)))).toBeCloseTo(128, 0)
    expect(judgeLighting(meanBrightness(toGray(flat(4))))).toBe("covered")
    expect(judgeLighting(meanBrightness(toGray(flat(30))))).toBe("dark")
    expect(judgeLighting(meanBrightness(toGray(flat(128))))).toBe("ok")
    expect(judgeLighting(meanBrightness(toGray(flat(250))))).toBe("bright")
  })

  it("weighs green most, as eyes do", () => {
    const green = new Uint8ClampedArray([0, 255, 0, 255])
    const blue = new Uint8ClampedArray([0, 0, 255, 255])
    expect(toGray(green)[0]).toBeGreaterThan(toGray(blue)[0]!)
  })
})

describe("sharpness", () => {
  it("calls a flat picture blurry and a detailed one sharp", () => {
    expect(judgeSharpness(edgeVariance(toGray(flat(128)), W, H))).toBe("blurry")
    expect(judgeSharpness(edgeVariance(toGray(checkerboard()), W, H))).toBe("ok")
  })

  it("copes with an empty or tiny frame", () => {
    expect(edgeVariance(new Uint8Array(0), 0, 0)).toBe(0)
    expect(edgeVariance(new Uint8Array(16), 4, 4)).toBe(0)
  })
})

describe("framing", () => {
  const centred = { x: 0.38, y: 0.2, width: 0.24, height: 0.42 }

  it("wants exactly one face", () => {
    expect(judgeFraming([])).toBe("no_face")
    expect(judgeFraming([centred, { ...centred, x: 0.05 }])).toBe("several")
    expect(judgeFraming([centred])).toBe("ok")
  })

  it("says when the face is too small, too big or off to one side", () => {
    expect(judgeFraming([{ x: 0.45, y: 0.3, width: 0.1, height: 0.18 }])).toBe("too_far")
    expect(judgeFraming([{ x: 0.2, y: 0.05, width: 0.6, height: 0.9 }])).toBe("too_close")
    expect(judgeFraming([{ ...centred, x: 0.02 }])).toBe("off_centre")
    expect(judgeFraming([{ ...centred, y: 0.55 }])).toBe("off_centre")
  })
})

describe("steady", () => {
  it("keeps the most frequent recent verdict, newest on a tie", () => {
    expect(steady([])).toBeUndefined()
    expect(steady(["ok", "dark", "ok", "ok"])).toBe("ok")
    expect(steady(["dark", "ok"])).toBe("ok")
    expect(steady(["ok", "dark", "dark"])).toBe("dark")
  })
})

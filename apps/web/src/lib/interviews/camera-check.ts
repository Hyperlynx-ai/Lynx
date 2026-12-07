/**
 * The camera check before an interview (roadmap 5.2): is there enough light,
 * is the picture sharp, and is one face in the middle of the frame? Ideas
 * from the prototype's camera check (luminance and Laplacian variance), with
 * framing from a real face detector instead of guessing skin colour.
 *
 * Everything here is advice: a candidate can start whatever the result
 * (proctoring flags, it never blocks; ADR 0013). It runs in the browser on
 * a small copy of the frame; nothing is uploaded.
 */

/** Width and height of the copy of the frame we analyse (16:9). */
export const SAMPLE_WIDTH = 320
export const SAMPLE_HEIGHT = 180

export type Lighting = "covered" | "dark" | "bright" | "ok"
export type Sharpness = "blurry" | "ok"
export type Framing = "no_face" | "several" | "too_far" | "too_close" | "off_centre" | "ok"

/** Thresholds from the prototype (0-255 brightness; Laplacian variance). */
const COVERED_BELOW = 12
const DARK_BELOW = 40
const BRIGHT_ABOVE = 225
const BLURRY_BELOW = 12

/** Brightness of each pixel (Rec. 601 luma) from RGBA bytes. */
export function toGray(rgba: Uint8ClampedArray): Uint8Array {
  const gray = new Uint8Array(rgba.length / 4)
  for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
    // Rounded: storing 127.9999 in a byte would truncate it to 127.
    gray[p] = Math.round(0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!)
  }
  return gray
}

export function meanBrightness(gray: Uint8Array): number {
  if (gray.length === 0) return 0
  let sum = 0
  for (const value of gray) sum += value
  return sum / gray.length
}

/**
 * How sharp the picture is: the variance of the Laplacian (edges), sampled
 * on a grid away from the borders. A blurry or smudged picture has few edges.
 */
export function edgeVariance(gray: Uint8Array, width: number, height: number, step = 4): number {
  const margin = 10
  let sum = 0
  let squares = 0
  let count = 0
  for (let y = margin; y < height - margin; y += step) {
    for (let x = margin; x < width - margin; x += step) {
      const i = y * width + x
      const lap = 4 * gray[i]! - gray[i - 1]! - gray[i + 1]! - gray[i - width]! - gray[i + width]!
      sum += lap
      squares += lap * lap
      count++
    }
  }
  if (count === 0) return 0
  const mean = sum / count
  return squares / count - mean * mean
}

export function judgeLighting(brightness: number): Lighting {
  if (brightness < COVERED_BELOW) return "covered"
  if (brightness < DARK_BELOW) return "dark"
  if (brightness > BRIGHT_ABOVE) return "bright"
  return "ok"
}

export function judgeSharpness(variance: number): Sharpness {
  return variance < BLURRY_BELOW ? "blurry" : "ok"
}

/** A detected face, in fractions of the frame (0 to 1). */
export type FaceBox = { x: number; y: number; width: number; height: number }

/**
 * Where the face is: one face, not too small or too big, roughly centred.
 * The camera preview is mirrored, but "centred" doesn't depend on the side.
 */
export function judgeFraming(faces: FaceBox[]): Framing {
  if (faces.length === 0) return "no_face"
  if (faces.length > 1) return "several"
  const face = faces[0]!
  if (face.width < 0.14) return "too_far"
  if (face.width > 0.5 || face.height > 0.8) return "too_close"
  const cx = face.x + face.width / 2
  const cy = face.y + face.height / 2
  if (Math.abs(cx - 0.5) > 0.18 || cy < 0.2 || cy > 0.65) return "off_centre"
  return "ok"
}

/**
 * The most frequent recent verdict, so the advice doesn't flicker with every
 * frame. Ties go to the newest.
 */
export function steady<T>(history: readonly T[]): T | undefined {
  const counts = new Map<T, number>()
  let best: T | undefined
  let bestCount = 0
  for (let i = history.length - 1; i >= 0; i--) {
    const value = history[i]!
    const count = (counts.get(value) ?? 0) + 1
    counts.set(value, count)
    if (count > bestCount) {
      best = value
      bestCount = count
    }
  }
  return best
}

/** What the candidate reads for each verdict: a label and, if needed, what to do. */
export const LIGHTING_ADVICE: Record<Lighting, { label: string; tip?: string }> = {
  ok: { label: "Good light" },
  dark: { label: "Too dark", tip: "Face a window or a lamp, or turn on a light." },
  bright: { label: "Too bright", tip: "Move away from a bright window behind or beside you." },
  covered: { label: "Camera covered", tip: "Check that nothing covers the camera." },
}

export const SHARPNESS_ADVICE: Record<Sharpness, { label: string; tip?: string }> = {
  ok: { label: "Sharp" },
  blurry: { label: "Blurry", tip: "Wipe the camera lens and hold the device still." },
}

export const FRAMING_ADVICE: Record<Framing, { label: string; tip?: string }> = {
  ok: { label: "Centred" },
  no_face: { label: "No face found", tip: "Sit facing the camera, with your whole face in view." },
  several: {
    label: "More than one person",
    tip: "Only you should be in view during the interview.",
  },
  too_far: { label: "Too far", tip: "Move a little closer to the camera." },
  too_close: { label: "Too close", tip: "Move back a little, so your head and shoulders show." },
  off_centre: { label: "Off centre", tip: "Move so your face is in the middle of the picture." },
}

import type { FaceDetector, ObjectDetector } from "@mediapipe/tasks-vision"

import {
  PROCTORING_FLAGS,
  type ProctoringCheck,
  type ProctoringFlag,
} from "@lynx/shared/interviews"

import { judgeLighting, meanBrightness, SAMPLE_HEIGHT, SAMPLE_WIDTH, toGray } from "./camera-check"
import { loadFaceDetector } from "./face-detector"
import { loadPhoneDetector } from "./phone-detector"
import type { ReportedMoment } from "./proctor-report"
import { FlagTracker, turnedAway } from "./proctor-rules"

/** How often the camera is checked. */
const TICK_MS = 1000
/** The phone check is heavier: every other tick. */
const PHONE_EVERY = 2
/** Give up waiting for a detector after this (the other checks run anyway). */
const LOAD_TIMEOUT_MS = 30_000
const SNAPSHOT_QUALITY = 0.7

const CAMERA_FLAGS: readonly ProctoringFlag[] = [
  "camera_covered",
  "no_face",
  "several_faces",
  "looking_away",
]

function withTimeout<T>(promise: Promise<T>): Promise<T | null> {
  return Promise.race([
    promise,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), LOAD_TIMEOUT_MS)),
  ])
}

/**
 * Proctoring in the candidate's browser (chunk 5.6, ADR 0013): once a second
 * it looks at a small copy of the camera (faces with MediaPipe, a phone every
 * other second, a covered or switched-off camera) and it listens for the tab
 * being hidden, another window taking focus and full screen being left.
 * Nothing leaves the browser except flagged moments, with a 320x180 JPEG of
 * camera flags. It flags; people decide (AI-05).
 */
export class InterviewProctor {
  private readonly tracker: FlagTracker
  private readonly video: HTMLVideoElement
  private readonly canvas: HTMLCanvasElement
  private readonly context: CanvasRenderingContext2D | null
  private readonly pictures = new Map<ProctoringFlag, string>()
  private readonly listeners: (() => void)[] = []
  /** Full screen is only watched if the interview started in it. */
  private readonly fullScreen: boolean
  private face: FaceDetector | null = null
  private phone: ObjectDetector | null = null
  private camera: MediaStreamTrack | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private ticks = 0
  private framed = false
  private stopped = false

  constructor(
    private readonly onMoment: (moment: ReportedMoment) => void,
    origin = Date.now()
  ) {
    this.video = document.createElement("video")
    this.video.muted = true
    this.video.playsInline = true
    this.canvas = document.createElement("canvas")
    this.canvas.width = SAMPLE_WIDTH
    this.canvas.height = SAMPLE_HEIGHT
    this.context = this.canvas.getContext("2d", { willReadFrequently: true })
    this.fullScreen = Boolean(document.fullscreenElement)
    this.tracker = new FlagTracker(origin, {
      confirmed: (kind) => this.capture(kind),
      ended: (moment) => {
        const snapshot = this.pictures.get(moment.kind)
        this.pictures.delete(moment.kind)
        this.onMoment(snapshot ? { ...moment, snapshot } : moment)
      },
    })
    this.watchPage()
  }

  /** Loads the detectors and starts the camera checks; returns the checks that run. */
  async load(): Promise<ProctoringCheck[]> {
    const [face, phone] = await Promise.allSettled([
      withTimeout(loadFaceDetector()),
      withTimeout(loadPhoneDetector()),
    ])
    this.face = face.status === "fulfilled" ? face.value : null
    this.phone = phone.status === "fulfilled" ? phone.value : null
    if (!this.stopped) this.timer = setInterval(() => this.tick(), TICK_MS)
    const checks: ProctoringCheck[] = ["tab"]
    if (this.face) checks.unshift("face")
    if (this.phone) checks.push("phone")
    if (this.fullScreen) checks.push("fullscreen")
    return checks
  }

  /** The candidate's camera, or null while it is off. */
  setCamera(track: MediaStreamTrack | null) {
    if (track === this.camera) return
    this.camera = track
    this.framed = false
    if (track) {
      this.video.srcObject = new MediaStream([track])
      void this.video.play().catch(() => undefined)
    } else {
      this.video.srcObject = null
    }
  }

  /** The flag to tell the candidate about now, if any. */
  notice(): ProctoringFlag | null {
    return this.tracker.notice(Date.now())
  }

  /** Ends the checks; anything still flagged is reported with its length so far. */
  stop() {
    if (this.stopped) return
    this.stopped = true
    if (this.timer) clearInterval(this.timer)
    this.tracker.stop(Date.now())
    for (const remove of this.listeners) remove()
    this.video.srcObject = null
  }

  private watchPage() {
    const check = () => this.checkPage(Date.now())
    const listen = (target: EventTarget, type: string) => {
      target.addEventListener(type, check)
      this.listeners.push(() => target.removeEventListener(type, check))
    }
    listen(document, "visibilitychange")
    listen(document, "fullscreenchange")
    listen(window, "blur")
    listen(window, "focus")
  }

  private checkPage(now: number) {
    this.tracker.update("tab_hidden", document.hidden, now)
    this.tracker.update("focus_lost", !document.hidden && !document.hasFocus(), now)
    if (this.fullScreen) this.tracker.update("fullscreen_exit", !document.fullscreenElement, now)
  }

  private tick() {
    const now = Date.now()
    this.checkPage(now)
    const track = this.camera
    const off = !track || track.readyState === "ended" || !track.enabled || track.muted
    this.tracker.update("camera_off", off, now)
    if (off || !this.context || this.video.readyState < 2) {
      this.framed = false
      for (const kind of CAMERA_FLAGS) this.tracker.update(kind, false, now)
      return
    }

    this.context.drawImage(this.video, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT)
    this.framed = true
    const frame = this.context.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT)
    const covered = judgeLighting(meanBrightness(toGray(frame.data))) === "covered"
    this.tracker.update("camera_covered", covered, now)

    let faces: { keypoints?: { x: number; y: number }[] }[] | null = null
    if (!covered && this.face) {
      try {
        faces = this.face.detectForVideo(this.video, performance.now()).detections
      } catch {
        faces = null
      }
    }
    this.tracker.update("no_face", faces !== null && faces.length === 0, now)
    this.tracker.update("several_faces", faces !== null && faces.length > 1, now)
    this.tracker.update(
      "looking_away",
      faces !== null && faces.length === 1 && turnedAway(faces[0]!.keypoints ?? []),
      now
    )

    if (this.phone && !covered && this.ticks++ % PHONE_EVERY === 0) {
      let seen = false
      try {
        seen = this.phone
          .detectForVideo(this.video, performance.now())
          .detections.some((d) => d.categories.some((c) => c.categoryName === "cell phone"))
      } catch {
        seen = false
      }
      this.tracker.update("phone", seen, now)
    }
  }

  /** Keeps a small picture of the moment a camera flag was confirmed. */
  private capture(kind: ProctoringFlag) {
    if (!PROCTORING_FLAGS[kind].snapshot || !this.framed) return
    try {
      const url = this.canvas.toDataURL("image/jpeg", SNAPSHOT_QUALITY)
      this.pictures.set(kind, url.slice(url.indexOf(",") + 1))
    } catch {
      // A tainted or empty canvas: the moment is reported without a picture.
    }
  }
}

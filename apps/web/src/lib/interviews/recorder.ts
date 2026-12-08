/**
 * Records a verification interview in the candidate's browser (chunk 5.5,
 * ADR 0013): the candidate's camera at 480p and both voices (theirs and
 * Lynx's), with MediaRecorder. Browser only.
 *
 * The camera is drawn onto a canvas rather than recorded directly, because
 * LiveKit stops and replaces the camera track when the candidate turns the
 * camera off and on again, which would end a direct recording. Both voices
 * are mixed with Web Audio, so a muted or replaced microphone is simply
 * silent for that stretch.
 */

import { RECORDING_MAX_BYTES, type RecordingMediaType } from "@lynx/shared/interviews"

/** 16:9 at 480p, 15 frames a second: enough to see the candidate, light to upload. */
export const RECORDING_WIDTH = 854
export const RECORDING_HEIGHT = 480
const FPS = 15
/** About 30 MB for 12 minutes, under Supabase's 50 MB file limit on the free plan. */
const VIDEO_BITS_PER_SECOND = 300_000
const AUDIO_BITS_PER_SECOND = 32_000
/** The recorder hands over data every few seconds, so a crash loses little of what's in memory. */
const TIMESLICE_MS = 5_000

/** Preferred formats, best first: WebM (Chrome, Edge, Firefox), then MP4 (Safari). */
const FORMATS: { mimeType: string; mediaType: RecordingMediaType }[] = [
  { mimeType: "video/webm;codecs=vp8,opus", mediaType: "video/webm" },
  { mimeType: "video/webm", mediaType: "video/webm" },
  { mimeType: "video/mp4;codecs=avc1,mp4a", mediaType: "video/mp4" },
  { mimeType: "video/mp4", mediaType: "video/mp4" },
]

/** The first format this browser can record, or null if it can't record at all. */
export function pickFormat(
  isTypeSupported: (type: string) => boolean = (type) =>
    typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type)
) {
  return FORMATS.find((f) => isTypeSupported(f.mimeType)) ?? null
}

export type Recording = { blob: Blob; mediaType: RecordingMediaType; limitReached: boolean }

type Voice = "candidate" | "lynx"

export class InterviewRecorder {
  private readonly format: (typeof FORMATS)[number]
  private readonly canvas: HTMLCanvasElement
  private readonly video: HTMLVideoElement
  private readonly audio: AudioContext
  private readonly mix: MediaStreamAudioDestinationNode
  private readonly voices = new Map<Voice, { track: MediaStreamTrack; node: AudioNode }>()
  private camera: MediaStreamTrack | null = null
  private recorder: MediaRecorder | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private chunks: Blob[] = []
  private size = 0
  private limitReached = false

  /** Null when this browser can't record (the interview goes ahead without a recording). */
  static create(): InterviewRecorder | null {
    const format = pickFormat()
    if (!format || typeof AudioContext === "undefined") return null
    return new InterviewRecorder(format)
  }

  private constructor(format: (typeof FORMATS)[number]) {
    this.format = format
    this.canvas = document.createElement("canvas")
    this.canvas.width = RECORDING_WIDTH
    this.canvas.height = RECORDING_HEIGHT
    this.video = document.createElement("video")
    this.video.muted = true
    this.video.playsInline = true
    this.audio = new AudioContext()
    this.mix = this.audio.createMediaStreamDestination()
  }

  get bytes() {
    return this.size
  }

  get recording() {
    return this.recorder?.state === "recording"
  }

  start() {
    if (this.recorder) return
    void this.audio.resume().catch(() => undefined)
    this.timer = setInterval(() => this.draw(), 1000 / FPS)
    const [frames] = this.canvas.captureStream(FPS).getVideoTracks()
    const [voices] = this.mix.stream.getAudioTracks()
    const stream = new MediaStream([frames, voices].filter((t): t is MediaStreamTrack => !!t))
    const recorder = new MediaRecorder(stream, {
      mimeType: this.format.mimeType,
      videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
      audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
    })
    recorder.ondataavailable = (event) => {
      if (!event.data.size) return
      this.chunks.push(event.data)
      this.size += event.data.size
      // Stop before the upload limit; what was recorded so far is kept.
      if (this.size > RECORDING_MAX_BYTES - 1024 * 1024 && recorder.state === "recording") {
        this.limitReached = true
        recorder.stop()
      }
    }
    recorder.start(TIMESLICE_MS)
    this.recorder = recorder
  }

  /** The browser paused audio (autoplay rules): call from a click, like "Turn on sound". */
  resume() {
    void this.audio.resume().catch(() => undefined)
  }

  /** The candidate's camera, or null while it is off. */
  setCamera(track: MediaStreamTrack | null) {
    if (track === this.camera) return
    this.camera = track
    if (track) {
      this.video.srcObject = new MediaStream([track])
      void this.video.play().catch(() => undefined)
    } else {
      this.video.srcObject = null
    }
  }

  /** One of the two voices, or null while it has no track. */
  setVoice(voice: Voice, track: MediaStreamTrack | null) {
    const current = this.voices.get(voice)
    if (current?.track === track) return
    current?.node.disconnect()
    this.voices.delete(voice)
    if (!track) return
    const node = this.audio.createMediaStreamSource(new MediaStream([track]))
    node.connect(this.mix)
    this.voices.set(voice, { track, node })
  }

  /** Stops and returns the recording, or null if nothing was recorded. */
  async stop(): Promise<Recording | null> {
    const recorder = this.recorder
    if (recorder && recorder.state !== "inactive") {
      await new Promise<void>((resolve) => {
        recorder.addEventListener("stop", () => resolve(), { once: true })
        recorder.stop()
      })
    }
    this.close()
    if (!this.size) return null
    return {
      blob: new Blob(this.chunks, { type: this.format.mediaType }),
      mediaType: this.format.mediaType,
      limitReached: this.limitReached,
    }
  }

  /** Frees the camera copy, the canvas loop and the audio graph. */
  close() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    for (const { node } of this.voices.values()) node.disconnect()
    this.voices.clear()
    this.video.srcObject = null
    void this.audio.close().catch(() => undefined)
  }

  private draw() {
    const ctx = this.canvas.getContext("2d")
    if (!ctx) return
    ctx.fillStyle = "black" // the video's letterbox, like the room's background
    ctx.fillRect(0, 0, RECORDING_WIDTH, RECORDING_HEIGHT)
    const { videoWidth: w, videoHeight: h } = this.video
    if (!this.camera || !w || !h) return
    // Fit the camera inside the frame, keeping its shape.
    const scale = Math.min(RECORDING_WIDTH / w, RECORDING_HEIGHT / h)
    const dw = w * scale
    const dh = h * scale
    ctx.drawImage(this.video, (RECORDING_WIDTH - dw) / 2, (RECORDING_HEIGHT - dh) / 2, dw, dh)
  }
}

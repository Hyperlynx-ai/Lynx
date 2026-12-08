"use client"

import { useEffect, useRef, useState } from "react"

import {
  INTERVIEW_TRACKS,
  type InterviewKind,
  type InterviewTrack,
  isProctored,
  isRecorded,
} from "@lynx/shared/interviews"
import { Badge } from "@lynx/ui/components/badge"
import { Button } from "@lynx/ui/components/button"
import { Field } from "@lynx/ui/components/field"
import { Headline } from "@lynx/ui/components/headline"
import { Notice } from "@lynx/ui/components/notice"
import { Select } from "@lynx/ui/components/select"

import { startInterview } from "@/lib/interviews/actions"
import { pickFormat } from "@/lib/interviews/recorder"
import {
  edgeVariance,
  type FaceBox,
  FRAMING_ADVICE,
  type Framing,
  judgeFraming,
  judgeLighting,
  judgeSharpness,
  LIGHTING_ADVICE,
  type Lighting,
  meanBrightness,
  SAMPLE_HEIGHT,
  SAMPLE_WIDTH,
  SHARPNESS_ADVICE,
  type Sharpness,
  steady,
  toGray,
} from "@/lib/interviews/camera-check"
import { type InterviewJob, startError } from "@/lib/interviews/copy"
import { loadFaceDetector } from "@/lib/interviews/face-detector"

import type { ConsentChoices } from "./consent-step"

export type ChosenDevices = { camera?: string; microphone?: string }

type Props = {
  kind: InterviewKind
  track: InterviewTrack
  /** The job track (5.7): the job it is for. */
  job?: InterviewJob & { jobId: string }
  choices: ConsentChoices
  onBack: () => void
  onStarted: (
    started: { interviewId: string; serverUrl: string; token: string },
    devices: ChosenDevices
  ) => void
}

type Media =
  | { status: "asking" }
  | { status: "ready"; stream: MediaStream }
  | { status: "blocked" | "missing" | "busy" | "unsupported" | "failed" }

const MEDIA_ERRORS = {
  blocked: {
    title: "Your browser blocked the camera or microphone",
    body: "Allow both for this site (look for the camera icon in the address bar), then try again.",
  },
  missing: {
    title: "No camera or microphone found",
    body: "Connect a camera and a microphone, or use a phone or laptop that has them, then try again.",
  },
  busy: {
    title: "Your camera or microphone is in use",
    body: "Close other apps or tabs that use them (video calls, for example), then try again.",
  },
  unsupported: {
    title: "This browser can't use the camera here",
    body: "Open Hyperlynx in a current version of Chrome, Edge, Safari or Firefox.",
  },
  failed: {
    title: "The camera or microphone didn't start",
    body: "Try again. If it keeps happening, restart the browser.",
  },
} as const

function mediaError(error: unknown): keyof typeof MEDIA_ERRORS {
  const name = error instanceof DOMException ? error.name : ""
  if (name === "NotAllowedError" || name === "SecurityError") return "blocked"
  if (name === "NotFoundError" || name === "OverconstrainedError") return "missing"
  if (name === "NotReadableError" || name === "AbortError") return "busy"
  return "failed"
}

const stopAll = (stream: MediaStream) => stream.getTracks().forEach((t) => t.stop())

const remember = <T,>(list: T[], value: T) => {
  list.push(value)
  if (list.length > 4) list.shift()
}

type Verdicts = { lighting?: Lighting; sharpness?: Sharpness; framing?: Framing | "unavailable" }

/**
 * Camera and microphone check before the interview (roadmap 5.2): a mirrored
 * preview, a microphone level, and advice on light, sharpness and framing.
 * All advice; only a working camera and microphone are required.
 */
export function DeviceCheck({ kind, track, job, choices, onBack, onStarted }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [cameraId, setCameraId] = useState("")
  const [micId, setMicId] = useState("")
  const [media, setMedia] = useState<Media>({ status: "asking" })
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([])
  const [mics, setMics] = useState<MediaDeviceInfo[]>([])
  const [level, setLevel] = useState(0)
  const [heard, setHeard] = useState(false)
  const [verdicts, setVerdicts] = useState<Verdicts>({})
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const stream = media.status === "ready" ? media.stream : null

  // Ask for the camera and microphone (again when the candidate picks another device).
  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMedia({ status: "unsupported" })
      return
    }
    let cancelled = false
    let current: MediaStream | null = null
    setMedia({ status: "asking" })
    navigator.mediaDevices
      .getUserMedia({
        video: {
          deviceId: cameraId ? { exact: cameraId } : undefined,
          width: { ideal: 854 },
          height: { ideal: 480 },
        },
        audio: { deviceId: micId ? { exact: micId } : undefined },
      })
      .then(async (s) => {
        if (cancelled) return stopAll(s)
        current = s
        setMedia({ status: "ready", stream: s })
        const all = await navigator.mediaDevices.enumerateDevices()
        setCameras(all.filter((d) => d.kind === "videoinput" && d.deviceId))
        setMics(all.filter((d) => d.kind === "audioinput" && d.deviceId))
      })
      .catch((e: unknown) => {
        if (!cancelled) setMedia({ status: mediaError(e) })
      })
    return () => {
      cancelled = true
      if (current) stopAll(current)
    }
  }, [cameraId, micId, attempt])

  // Show the preview.
  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream
  }, [stream])

  // Microphone level: loudness (RMS) ten times a second.
  useEffect(() => {
    if (!stream || stream.getAudioTracks().length === 0) return
    const audio = new AudioContext()
    void audio.resume()
    const analyser = audio.createAnalyser()
    analyser.fftSize = 1024
    audio.createMediaStreamSource(stream).connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples)
      let sum = 0
      for (const s of samples) sum += s * s
      const rms = Math.sqrt(sum / samples.length)
      setLevel(Math.min(1, rms * 5))
      if (rms > 0.02) setHeard(true)
    }, 100)
    return () => {
      clearInterval(timer)
      void audio.close()
    }
  }, [stream])

  // Camera advice twice a second, steadied over the last two seconds.
  useEffect(() => {
    const video = videoRef.current
    if (!stream || !video) return
    const canvas = document.createElement("canvas")
    canvas.width = SAMPLE_WIDTH
    canvas.height = SAMPLE_HEIGHT
    const context = canvas.getContext("2d", { willReadFrequently: true })
    if (!context) return
    let detector: Awaited<ReturnType<typeof loadFaceDetector>> | null = null
    let unavailable = false
    loadFaceDetector()
      .then((d) => (detector = d))
      .catch(() => (unavailable = true))
    const history = {
      lighting: [] as Lighting[],
      sharpness: [] as Sharpness[],
      framing: [] as Framing[],
    }
    const timer = setInterval(() => {
      if (video.readyState < 2 || !video.videoWidth) return
      context.drawImage(video, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT)
      const gray = toGray(context.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data)
      remember(history.lighting, judgeLighting(meanBrightness(gray)))
      remember(history.sharpness, judgeSharpness(edgeVariance(gray, SAMPLE_WIDTH, SAMPLE_HEIGHT)))
      if (detector) {
        const faces: FaceBox[] = detector
          .detectForVideo(video, performance.now())
          .detections.flatMap((d) =>
            d.boundingBox
              ? [
                  {
                    x: d.boundingBox.originX / video.videoWidth,
                    y: d.boundingBox.originY / video.videoHeight,
                    width: d.boundingBox.width / video.videoWidth,
                    height: d.boundingBox.height / video.videoHeight,
                  },
                ]
              : []
          )
        remember(history.framing, judgeFraming(faces))
      }
      setVerdicts({
        lighting: steady(history.lighting),
        sharpness: steady(history.sharpness),
        framing: unavailable ? "unavailable" : steady(history.framing),
      })
    }, 500)
    return () => clearInterval(timer)
  }, [stream])

  async function start() {
    if (!stream) return
    // Proctored interviews run in full screen (5.6). It needs this click, so ask
    // before anything is awaited; browsers that can't (phones) just carry on.
    if (isProctored(kind) && !document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => undefined)
    }
    setStarting(true)
    setError(null)
    const result = await startInterview({
      kind,
      track,
      ...(job ? { jobId: job.jobId } : {}),
      consent: true,
      shareResults: choices.shareResults,
      shareRecording: choices.shareRecording,
    })
    if (!result.ok) {
      setError(startError(result.error))
      setStarting(false)
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
      return
    }
    const camera = stream.getVideoTracks()[0]?.getSettings().deviceId
    const microphone = stream.getAudioTracks()[0]?.getSettings().deviceId
    onStarted(
      { interviewId: result.interviewId, serverUrl: result.serverUrl, token: result.token },
      { camera, microphone }
    )
  }

  const problem =
    media.status in MEDIA_ERRORS ? MEDIA_ERRORS[media.status as keyof typeof MEDIA_ERRORS] : null
  const ready = media.status === "ready"
  // Verification interviews are recorded (5.5): the browser must be able to.
  const [canRecord] = useState(() => !isRecorded(kind) || pickFormat() !== null)
  const currentCamera = stream?.getVideoTracks()[0]?.getSettings().deviceId ?? ""
  const currentMic = stream?.getAudioTracks()[0]?.getSettings().deviceId ?? ""

  return (
    <div className="flex max-w-6xl flex-col gap-gap-md">
      <Headline
        as="h1"
        size="title"
        title="Check your camera and microphone"
        className="[overflow-wrap:anywhere]"
        lede={`Lynx needs to see and hear you clearly for your ${job ? `interview for ${job.title}` : `${INTERVIEW_TRACKS[track].toLowerCase()} interview`}. The light, sharpness and framing checks are advice: you can start either way.`}
      />

      {problem ? (
        <Notice tone="error" title={problem.title}>
          <p>{problem.body}</p>
          <Button
            type="button"
            variant="heroSecondary"
            className="mt-3"
            onClick={() => setAttempt((n) => n + 1)}
          >
            Try again
          </Button>
        </Notice>
      ) : null}

      <div className="grid items-start gap-gap-md lg:grid-cols-[3fr_2fr]">
        <div className="relative aspect-video overflow-hidden border border-border bg-surface">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            aria-label="Your camera"
            className="size-full -scale-x-100 object-cover"
          />
          {!ready ? (
            <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-body text-text-secondary">
              {media.status === "asking"
                ? "Allow the camera and microphone when your browser asks."
                : "No camera picture."}
            </p>
          ) : null}
        </div>

        <ul className="flex flex-col border-t border-border" aria-label="Checks">
          <Check
            label="Camera"
            result={
              ready
                ? { tone: "accent", text: "Working" }
                : { tone: "neutral", text: problem ? "Not working" : "Waiting" }
            }
          />
          <Check
            label="Microphone"
            result={
              !ready
                ? { tone: "neutral", text: problem ? "Not working" : "Waiting" }
                : heard
                  ? { tone: "accent", text: "We hear you" }
                  : { tone: "warning", text: "Say something" }
            }
            tip={ready && !heard ? "Say a few words to test it." : undefined}
          >
            {ready ? (
              <span
                aria-hidden="true"
                className="mt-2 block h-1 w-full overflow-hidden bg-neutral-tint"
              >
                <span
                  className="block h-full origin-left bg-accent"
                  style={{ transform: `scaleX(${level})` }}
                />
              </span>
            ) : null}
          </Check>
          <Advice
            label="Light"
            verdict={verdicts.lighting}
            advice={LIGHTING_ADVICE}
            ready={ready}
            noCamera={problem !== null}
          />
          <Advice
            label="Sharpness"
            verdict={verdicts.sharpness}
            advice={SHARPNESS_ADVICE}
            ready={ready}
            noCamera={problem !== null}
          />
          {verdicts.framing === "unavailable" ? (
            <Check
              label="Framing"
              result={{ tone: "neutral", text: "Couldn't check" }}
              tip="Sit facing the camera, with your head and shoulders in view."
            />
          ) : (
            <Advice
              label="Framing"
              verdict={verdicts.framing}
              advice={FRAMING_ADVICE}
              ready={ready}
              noCamera={problem !== null}
            />
          )}
        </ul>
      </div>

      {cameras.length > 1 || mics.length > 1 ? (
        <div className="grid gap-gap-sm md:grid-cols-2">
          {cameras.length > 1 ? (
            <Field htmlFor="camera" label="Camera">
              <Select
                id="camera"
                value={currentCamera}
                onChange={(e) => setCameraId(e.target.value)}
              >
                {cameras.map((d, n) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Camera ${n + 1}`}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          {mics.length > 1 ? (
            <Field htmlFor="microphone" label="Microphone">
              <Select id="microphone" value={currentMic} onChange={(e) => setMicId(e.target.value)}>
                {mics.map((d, n) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Microphone ${n + 1}`}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </div>
      ) : null}

      {!canRecord ? (
        <Notice tone="error" title="This browser can't record the interview">
          Verification interviews are recorded. Use a recent Chrome, Edge, Firefox or Safari, or
          take a practice interview instead.
        </Notice>
      ) : null}

      {error ? (
        <Notice tone="error" title="The interview didn't start">
          {error}
        </Notice>
      ) : null}

      <div className="flex flex-wrap items-center gap-gap-md">
        <Button
          type="button"
          variant="heroPrimary"
          disabled={!ready || starting || !canRecord}
          onClick={() => void start()}
        >
          {starting ? "Starting…" : "Start interview"}
        </Button>
        <Button type="button" variant="link" onClick={onBack} disabled={starting}>
          Back
        </Button>
        <p className="text-small text-text-secondary">
          Lynx joins as soon as you start and greets you first.
          {isProctored(kind) ? " The interview opens in full screen." : null}
        </p>
      </div>
    </div>
  )
}

type Result = { tone: "accent" | "warning" | "neutral"; text: string }

function Check({
  label,
  result,
  tip,
  children,
}: {
  label: string
  result: Result
  tip?: string
  children?: React.ReactNode
}) {
  return (
    <li className="flex flex-col gap-1 border-b border-border-subtle py-3">
      <span className="flex items-center justify-between gap-gap-sm">
        <span className="text-label text-text-primary">{label}</span>
        <Badge tone={result.tone} dot>
          {result.text}
        </Badge>
      </span>
      {tip ? <span className="text-small text-text-secondary">{tip}</span> : null}
      {children}
    </li>
  )
}

function Advice<V extends string>({
  label,
  verdict,
  advice,
  ready,
  noCamera,
}: {
  label: string
  verdict: V | undefined
  advice: Record<V, { label: string; tip?: string }>
  ready: boolean
  /** The camera failed (blocked, missing, busy): nothing to check yet. */
  noCamera: boolean
}) {
  if (!ready || !verdict) {
    const text = ready ? "Checking" : noCamera ? "Needs the camera" : "Waiting"
    return <Check label={label} result={{ tone: "neutral", text }} />
  }
  const { label: text, tip } = advice[verdict]
  return <Check label={label} result={{ tone: tip ? "warning" : "accent", text }} tip={tip} />
}

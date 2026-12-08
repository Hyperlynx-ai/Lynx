"use client"

import {
  RoomAudioRenderer,
  SessionProvider,
  useAgent,
  useAudioPlayback,
  useLocalParticipant,
  useSession,
  useSessionMessages,
  VideoTrack,
} from "@livekit/components-react"
import { Captions, CaptionsOff, Mic, MicOff, PhoneOff, Video, VideoOff } from "lucide-react"
import { ConnectionState, Room, TokenSource, Track } from "livekit-client"
import { useEffect, useMemo, useRef, useState } from "react"

import { PROCTORING_FLAGS, type ProctoringFlag } from "@lynx/shared/interviews"
import { Badge } from "@lynx/ui/components/badge"
import { Button } from "@lynx/ui/components/button"
import { Notice } from "@lynx/ui/components/notice"

import { reportProctoring, startProctoring } from "@/lib/interviews/actions"
import { clock, PLANNED_SECONDS, questionOf } from "@/lib/interviews/copy"
import { InterviewProctor } from "@/lib/interviews/proctor"
import { ProctoringReporter } from "@/lib/interviews/proctor-report"
import { InterviewRecorder, type Recording } from "@/lib/interviews/recorder"

import type { ChosenDevices } from "./device-check"
import type { EndReason } from "./end-step"
import { LynxBars } from "./lynx-bars"

type Props = {
  interviewId: string
  serverUrl: string
  token: string
  devices: ChosenDevices
  /** Record the interview in the browser (verification interviews, 5.5). */
  record: boolean
  /** Proctor the interview in the browser (verification interviews, 5.6). */
  proctor: boolean
  onEnded: (reason: EndReason, recording: Recording | null) => void
}

/** The longest the end screen waits for the last flagged moments to be sent. */
const PROCTORING_FLUSH_MS = 5000

/** How long Lynx may take to join and get ready before we give up (LiveKit's default is 20 s). */
const AGENT_TIMEOUT_MS = 60_000

const AGENT_STATE_TEXT: Record<string, string> = {
  disconnected: "Connecting",
  connecting: "Connecting",
  "pre-connect-buffering": "Joining",
  initializing: "Joining",
  idle: "Ready",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
  failed: "Left",
}

/**
 * The interview room (roadmap 5.2), built on LiveKit's React session hooks.
 * apps/api has already sent Lynx to the room, so the session only joins with
 * the token it returned (a literal token source; no agent dispatch here).
 * Full screen over the app; the candidate's camera, Lynx's voice as a bar
 * band, live captions, and the controls in one row (components.md).
 */
export function InterviewRoom({
  interviewId,
  serverUrl,
  token,
  devices,
  record,
  proctor,
  onEnded,
}: Props) {
  const [room] = useState(
    () =>
      new Room({
        adaptiveStream: true,
        dynacast: true,
        // 480p is plenty for Lynx (Gemini sees frames at low resolution) and light on data.
        videoCaptureDefaults: {
          deviceId: devices.camera,
          resolution: { width: 854, height: 480, frameRate: 24 },
        },
        audioCaptureDefaults: { deviceId: devices.microphone },
      })
  )
  const tokenSource = useMemo(
    () => TokenSource.literal({ serverUrl, participantToken: token }),
    [serverUrl, token]
  )
  const session = useSession(tokenSource, {
    room,
    agentConnectTimeoutMilliseconds: AGENT_TIMEOUT_MS,
  })
  const [failedToConnect, setFailedToConnect] = useState(false)

  // Join once. React's development double-mount would otherwise join, leave
  // and join again, which Lynx would take as the candidate leaving.
  const latest = useRef(session)
  latest.current = session
  const started = useRef(false)
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current)
    if (!started.current) {
      started.current = true
      latest.current
        .start({ tracks: { microphone: { enabled: true }, camera: { enabled: true } } })
        .catch(() => setFailedToConnect(true))
    }
    return () => {
      leaveTimer.current = setTimeout(() => void latest.current.end(), 0)
    }
  }, [])

  return (
    <SessionProvider session={session}>
      <RoomAudioRenderer />
      <RoomView
        interviewId={interviewId}
        session={session}
        failedToConnect={failedToConnect}
        record={record}
        proctor={proctor}
        onEnded={onEnded}
      />
    </SessionProvider>
  )
}

function RoomView({
  interviewId,
  session,
  failedToConnect,
  record,
  proctor,
  onEnded,
}: {
  interviewId: string
  session: ReturnType<typeof useSession>
  failedToConnect: boolean
  record: boolean
  proctor: boolean
  onEnded: (reason: EndReason, recording: Recording | null) => void
}) {
  const agent = useAgent(session)
  const { messages } = useSessionMessages(session)
  const { isMicrophoneEnabled, isCameraEnabled, localParticipant } = useLocalParticipant()
  const { canPlayAudio, startAudio } = useAudioPlayback(session.room)
  const [captions, setCaptions] = useState(true)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const talked = useRef(false)
  const wasConnected = useRef(false)
  const ended = useRef(false)
  const recording = useRecording(
    record && agent.isConnected,
    localParticipant,
    agent.microphoneTrack
  )
  const proctoring = useProctoring(proctor && agent.isConnected, interviewId, localParticipant)

  function finish(reason: EndReason) {
    if (ended.current) return
    ended.current = true
    const saved = recording.stop()
    const flagged = proctoring.stop()
    // The end screen isn't proctored: give the candidate their screen back.
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    void Promise.all([session.end().catch(() => undefined), saved, flagged]).then(([, file]) =>
      onEnded(reason, file)
    )
  }

  // The clock starts when Lynx is ready to talk.
  useEffect(() => {
    if (agent.isConnected && !talked.current) {
      talked.current = true
      setStartedAt(Date.now())
    }
  }, [agent.isConnected])
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  // Lynx leaving the room (it ends the interview, or something broke) shows
  // as "failed" in LiveKit's hook; the end screen asks the API what happened.
  useEffect(() => {
    if (agent.state === "failed") finish(talked.current ? "lynx_left" : "lynx_missing")
    // finish only reads refs and stable callbacks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent.state])

  // Losing the connection for good (LiveKit already retried).
  useEffect(() => {
    if (session.isConnected) wasConnected.current = true
    else if (wasConnected.current && session.connectionState === ConnectionState.Disconnected) {
      finish("connection_lost")
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.isConnected, session.connectionState])

  useEffect(() => {
    if (failedToConnect) finish("connection_lost")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failedToConnect])

  // Leaving the page ends the interview: ask first.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [])

  const lastLynx = [...messages].reverse().find((m) => m.type === "agentTranscript")
  const lastYou = [...messages].reverse().find((m) => m.type === "userTranscript")
  const elapsed = startedAt === null ? 0 : (now - startedAt) / 1000
  const reconnecting =
    session.connectionState === ConnectionState.Reconnecting ||
    session.connectionState === ConnectionState.SignalReconnecting
  const camera = session.local.cameraTrack
  const question = questionOf(agent.attributes)

  return (
    <section
      aria-label="Interview with Lynx"
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background"
    >
      <header className="flex h-16 shrink-0 items-center justify-between gap-gap-sm border-b border-border-subtle px-4 md:px-8">
        <p className="flex items-center gap-gap-sm">
          <span className="text-label text-text-primary">Lynx</span>
          <Badge tone={agent.isConnected ? "accent" : "neutral"} dot>
            {AGENT_STATE_TEXT[agent.state] ?? "Connecting"}
          </Badge>
        </p>
        <div className="flex items-center gap-gap-md">
          {recording.on ? (
            <p className="flex items-center gap-2 text-small text-text-secondary">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-pill bg-error motion-safe:animate-pulse"
              />
              <span className="sr-only sm:not-sr-only">Recording</span>
            </p>
          ) : null}
          {question ? (
            <p className="text-small text-text-secondary tabular">
              <span className="sr-only sm:not-sr-only">Question </span>
              {question.n} of {question.total}
            </p>
          ) : null}
          <p className="font-mono text-mono text-text-secondary tabular">
            <span className="text-text-primary">{clock(elapsed)}</span> / {clock(PLANNED_SECONDS)}
          </p>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-gap-md p-4 md:p-8">
        {reconnecting ? (
          <Notice title="Reconnecting">Your connection dropped for a moment. Hold on.</Notice>
        ) : null}
        {!canPlayAudio ? (
          <Notice title="Your browser paused Lynx's voice">
            <Button
              type="button"
              variant="heroSecondary"
              className="mt-3"
              onClick={() => {
                void startAudio()
                recording.resume()
              }}
            >
              Turn on sound
            </Button>
          </Notice>
        ) : null}
        {agent.isPending ? (
          <Notice title="Lynx is joining">This usually takes a few seconds.</Notice>
        ) : null}
        {proctoring.notice ? <ProctoringNotice flag={proctoring.notice} /> : null}

        <div className="grid gap-gap-md lg:grid-cols-2">
          <div className="relative flex aspect-video items-center justify-center border border-border bg-surface">
            <LynxBars track={agent.microphoneTrack} speaking={agent.state === "speaking"} />
            <span className="absolute bottom-3 left-3 text-small text-text-secondary">Lynx</span>
          </div>
          <div className="relative aspect-video overflow-hidden border border-border bg-surface">
            {camera && isCameraEnabled ? (
              <VideoTrack trackRef={camera} className="size-full -scale-x-100 object-cover" />
            ) : (
              <p className="absolute inset-0 flex items-center justify-center text-body text-text-secondary">
                Your camera is off
              </p>
            )}
            <span className="absolute bottom-3 left-3 text-small text-text-secondary">You</span>
          </div>
        </div>

        {captions ? (
          <div aria-live="polite" className="mx-auto flex min-h-24 w-full max-w-3xl flex-col gap-2">
            {lastLynx ? (
              <p className="line-clamp-3 text-lede text-text-primary">
                <span className="text-text-secondary">Lynx: </span>
                {lastLynx.message}
              </p>
            ) : null}
            {lastYou && lastYou.timestamp > (lastLynx?.timestamp ?? 0) ? (
              <p className="line-clamp-2 text-body text-text-secondary">You: {lastYou.message}</p>
            ) : null}
          </div>
        ) : null}
      </div>

      <footer className="sticky bottom-0 flex shrink-0 flex-wrap items-center justify-center gap-gap-sm border-t border-border-subtle bg-background px-4 py-4">
        {confirmEnd ? (
          <>
            <p className="w-full text-center text-body text-text-secondary md:w-auto">
              End the interview now? It still counts as one of your interviews.
            </p>
            <Button type="button" variant="heroSecondary" onClick={() => finish("you_left")}>
              <PhoneOff aria-hidden="true" className="size-4" />
              End interview
            </Button>
            <Button type="button" variant="link" onClick={() => setConfirmEnd(false)}>
              Keep going
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="heroSecondary"
              aria-pressed={!isMicrophoneEnabled}
              onClick={() => void localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)}
            >
              {isMicrophoneEnabled ? (
                <Mic aria-hidden="true" className="size-4" />
              ) : (
                <MicOff aria-hidden="true" className="size-4" />
              )}
              {isMicrophoneEnabled ? "Mute" : "Unmute"}
            </Button>
            <Button
              type="button"
              variant="heroSecondary"
              aria-pressed={!isCameraEnabled}
              onClick={() => void localParticipant.setCameraEnabled(!isCameraEnabled)}
            >
              {isCameraEnabled ? (
                <Video aria-hidden="true" className="size-4" />
              ) : (
                <VideoOff aria-hidden="true" className="size-4" />
              )}
              {isCameraEnabled ? "Stop camera" : "Start camera"}
            </Button>
            <Button
              type="button"
              variant="heroSecondary"
              aria-pressed={captions}
              onClick={() => setCaptions((on) => !on)}
            >
              {captions ? (
                <Captions aria-hidden="true" className="size-4" />
              ) : (
                <CaptionsOff aria-hidden="true" className="size-4" />
              )}
              Captions
            </Button>
            <Button type="button" variant="heroSecondary" onClick={() => setConfirmEnd(true)}>
              <PhoneOff aria-hidden="true" className="size-4" />
              End interview
            </Button>
          </>
        )}
      </footer>
    </section>
  )
}

type AgentAudio = ReturnType<typeof useAgent>["microphoneTrack"]

/**
 * Records the interview while `active` (Lynx has joined a verification
 * interview), feeding the recorder the current camera and both voices. The
 * tracks are looked up every second rather than from renders, because LiveKit
 * swaps the camera's track when it is turned off and on.
 */
function useRecording(
  active: boolean,
  localParticipant: ReturnType<typeof useLocalParticipant>["localParticipant"],
  lynxAudio: AgentAudio
) {
  const [recorder, setRecorder] = useState<InterviewRecorder | null>(null)
  const sources = useRef({ localParticipant, lynxAudio })
  sources.current = { localParticipant, lynxAudio }
  const created = useRef(false)

  useEffect(() => {
    if (!active || created.current) return
    created.current = true
    const made = InterviewRecorder.create()
    if (!made) return
    made.start()
    setRecorder(made)
  }, [active])

  useEffect(() => {
    if (!recorder) return
    const sync = () => {
      const { localParticipant: me, lynxAudio: lynx } = sources.current
      const camera = me.getTrackPublication(Track.Source.Camera)
      recorder.setCamera(
        camera && !camera.isMuted ? (camera.track?.mediaStreamTrack ?? null) : null
      )
      const mic = me.getTrackPublication(Track.Source.Microphone)
      recorder.setVoice("candidate", mic?.track?.mediaStreamTrack ?? null)
      recorder.setVoice("lynx", lynx?.publication?.track?.mediaStreamTrack ?? null)
    }
    sync()
    const timer = setInterval(sync, 1000)
    return () => clearInterval(timer)
  }, [recorder])

  // Leaving the room without finishing (the page closes) frees the recorder.
  const latest = useRef(recorder)
  latest.current = recorder
  useEffect(() => () => latest.current?.close(), [])

  return {
    on: recorder !== null,
    resume: () => recorder?.resume(),
    stop: (): Promise<Recording | null> =>
      latest.current ? latest.current.stop().catch(() => null) : Promise.resolve(null),
  }
}

/**
 * What proctoring noticed, while it lasts (5.6): a calm info notice, never an
 * alarm. Leaving full screen offers the way back (it needs a click).
 */
function ProctoringNotice({ flag }: { flag: ProctoringFlag }) {
  return (
    <Notice title={PROCTORING_FLAGS[flag].notice}>
      This moment is noted for the integrity check; it doesn&apos;t end or fail your interview.
      {flag === "fullscreen_exit" ? (
        <span className="mt-3 block">
          <Button
            type="button"
            variant="heroSecondary"
            onClick={() => void document.documentElement.requestFullscreen?.().catch(() => {})}
          >
            Return to full screen
          </Button>
        </span>
      ) : null}
    </Notice>
  )
}

/**
 * Proctors the interview while `active` (Lynx has joined a verification
 * interview): the proctor watches the camera and the page, and the reporter
 * sends flagged moments to apps/api as they end. Times count from when Lynx
 * joined, like the recording, so an admin can find each moment in it.
 */
function useProctoring(
  active: boolean,
  interviewId: string,
  localParticipant: ReturnType<typeof useLocalParticipant>["localParticipant"]
) {
  const [proctor, setProctor] = useState<InterviewProctor | null>(null)
  const [notice, setNotice] = useState<ProctoringFlag | null>(null)
  const reporter = useRef<ProctoringReporter | null>(null)
  const me = useRef(localParticipant)
  me.current = localParticipant
  const created = useRef(false)

  useEffect(() => {
    if (!active || created.current) return
    created.current = true
    const report = new ProctoringReporter(interviewId, {
      start: startProctoring,
      report: reportProctoring,
    })
    const made = new InterviewProctor((moment) => report.add(moment))
    reporter.current = report
    setProctor(made)
    void made.load().then((checks) => report.start(checks))
  }, [active, interviewId])

  useEffect(() => {
    if (!proctor) return
    const sync = () => {
      const camera = me.current.getTrackPublication(Track.Source.Camera)
      proctor.setCamera(camera && !camera.isMuted ? (camera.track?.mediaStreamTrack ?? null) : null)
      setNotice(proctor.notice())
    }
    sync()
    const timer = setInterval(sync, 1000)
    return () => clearInterval(timer)
  }, [proctor])

  // Leaving the room without finishing (the page closes) stops the checks.
  const latest = useRef(proctor)
  latest.current = proctor
  useEffect(() => () => latest.current?.stop(), [])

  return {
    notice,
    /** Stops watching and sends what's left (waiting at most a few seconds). */
    stop: async () => {
      latest.current?.stop()
      const sent = reporter.current?.flush()
      if (!sent) return
      await Promise.race([sent, new Promise((r) => setTimeout(r, PROCTORING_FLUSH_MS))])
    },
  }
}

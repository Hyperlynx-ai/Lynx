"""One interview: from dispatch to the transcript sent back to apps/api.

The model interviews; this code owns the clock, who Lynx listens to, when the
interview ends and what gets reported (building-livekit-agents: the model
interprets, the code owns the state). Gemini Live is untested until the owner
has a suitable key (KL-36).
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

from google.genai import types
from livekit.agents import (
    Agent,
    AgentSession,
    CloseEvent,
    ConversationItemAddedEvent,
    JobContext,
    RunContext,
    function_tool,
    room_io,
)
from livekit.plugins import google

from .api import EndStatus, InterviewContext, LynxApi
from .config import RealtimeModelSpec, api_hosts, realtime_model
from .job import parse_job_metadata
from .prompts import OPENING, WRAP_UP, instructions
from .transcript import Transcript

log = logging.getLogger("lynx.interview")

#: How long Lynx waits for the candidate to join before calling it a no-show.
NO_SHOW_SECONDS = 180
#: The wrap-up is asked for this long before the planned end.
WRAP_UP_BEFORE_SECONDS = 60
#: Hard stop this long after the planned end, whatever happens.
HARD_STOP_AFTER_SECONDS = 90
#: After finish_interview, wait this long for the goodbye to finish playing.
GOODBYE_GRACE_SECONDS = 20


def build_realtime_model(spec: RealtimeModelSpec) -> google.realtime.RealtimeModel:
    """The interviewer's realtime model. Only Gemini Live (owner decision 2026-12-03)."""
    if spec.provider != "google":
        raise ValueError(f"unsupported realtime provider {spec.provider!r}")
    return google.realtime.RealtimeModel(
        model=spec.model,
        voice=spec.voice or "Puck",
        # Without compression, Gemini Live ends audio-and-video sessions after
        # about 2 minutes; a sliding window keeps a 12-minute interview going.
        context_window_compression=types.ContextWindowCompressionConfig(
            sliding_window=types.SlidingWindow(),
        ),
        # Fewer tokens per camera frame: Lynx needs presence, not detail.
        media_resolution=types.MediaResolution.MEDIA_RESOLUTION_LOW,
    )


@dataclass
class Outcome:
    """What happened, decided by code (not by the model)."""

    status: EndStatus = "failed"
    reason: str = "agent_error"
    finished: asyncio.Event = field(default_factory=asyncio.Event)

    def end(self, status: EndStatus, reason: str) -> None:
        if not self.finished.is_set():
            self.status, self.reason = status, reason
            self.finished.set()


class Interviewer(Agent):
    def __init__(self, prompt: str, on_finish: Callable[[], None]) -> None:
        super().__init__(instructions=prompt)
        self._on_finish = on_finish

    @function_tool
    async def finish_interview(self, context: RunContext) -> str:
        """Call this once you have said goodbye: when your questions are done,
        when you were told time is up, or when the candidate clearly asked to stop."""
        self._on_finish()
        return "The interview is ending. Don't say anything else."


async def _wait_until_quiet(session: AgentSession) -> None:
    """Waits for Lynx to stop speaking (the goodbye), up to GOODBYE_GRACE_SECONDS."""

    async def quiet_for_a_moment() -> None:
        quiet = 0.0
        while quiet < 1.5:
            await asyncio.sleep(0.25)
            quiet = 0.0 if session.agent_state == "speaking" else quiet + 0.25

    try:
        async with asyncio.timeout(GOODBYE_GRACE_SECONDS):
            await quiet_for_a_moment()
    except TimeoutError:
        pass


async def run_interview(
    ctx: JobContext,
    api_factory: Callable[..., LynxApi] = LynxApi,
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
) -> None:
    job = parse_job_metadata(ctx.job.metadata, api_hosts())
    api = api_factory(job)
    outcome = Outcome()
    transcript = Transcript()

    async def report(_reason: str = "") -> None:
        try:
            await api.finished(
                outcome.status, transcript.entries(), int(transcript.elapsed()), outcome.reason
            )
        except Exception:  # the API keeps the interview as abandoned after an hour
            log.exception("couldn't report interview %s", job.interview_id)
        finally:
            await api.aclose()

    ctx.add_shutdown_callback(report)

    try:
        context: InterviewContext = await api.context()
        spec = realtime_model()
        await ctx.connect()
        try:
            await asyncio.wait_for(
                ctx.wait_for_participant(identity=context.candidate_identity),
                timeout=NO_SHOW_SECONDS,
            )
        except TimeoutError:
            outcome.end("no_show", "candidate_never_joined")
            ctx.shutdown("no_show")
            return

        session = AgentSession(llm=build_realtime_model(spec))
        planned = context.minutes * 60

        @session.on("conversation_item_added")
        def _on_item(event: ConversationItemAddedEvent) -> None:
            item = event.item
            role = getattr(item, "role", None)
            text = getattr(item, "text_content", None)
            if isinstance(role, str):
                transcript.add(role, text if isinstance(text, str) else None)

        @session.on("close")
        def _on_close(event: CloseEvent) -> None:
            # The model's connection failed for good, or the candidate left.
            if event.error is not None:
                outcome.end("failed", "model_error")
            elif transcript.elapsed() >= planned / 2:
                outcome.end("completed", "candidate_left")
            else:
                outcome.end("abandoned", "candidate_left_early")

        await session.start(
            agent=Interviewer(
                instructions(context), lambda: outcome.end("completed", "finished_by_lynx")
            ),
            room=ctx.room,
            room_options=room_io.RoomOptions(
                participant_identity=context.candidate_identity,
                video_input=True,
            ),
        )
        await api.started(spec.name)
        session.generate_reply(instructions=OPENING)

        async def clock() -> None:
            await sleep(max(0, planned - WRAP_UP_BEFORE_SECONDS))
            if not outcome.finished.is_set():
                session.generate_reply(instructions=WRAP_UP)
            await sleep(WRAP_UP_BEFORE_SECONDS + HARD_STOP_AFTER_SECONDS)
            outcome.end("completed", "time_limit")

        timer = asyncio.create_task(clock())
        await outcome.finished.wait()
        timer.cancel()
        await _wait_until_quiet(session)
        ctx.shutdown(outcome.reason)
    except Exception:
        log.exception("interview %s failed", job.interview_id)
        outcome.end("failed", "agent_error")
        ctx.shutdown("agent_error")

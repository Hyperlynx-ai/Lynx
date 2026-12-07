"""One interview: from dispatch to the transcript sent back to apps/api.

The model interviews; this code owns the clock, who Lynx listens to, which
question comes next and at what difficulty, when the interview ends and what
gets reported (building-livekit-agents: the model interprets, the code owns
the state). Untested against a real model until the owner has a suitable key
(KL-36).
"""

import asyncio
import contextlib
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, Literal

from livekit import rtc
from livekit.agents import (
    Agent,
    AgentSession,
    CloseEvent,
    ConversationItemAddedEvent,
    JobContext,
    RunContext,
    function_tool,
    llm,
    room_io,
)

from .api import EndStatus, InterviewContext, LynxApi
from .config import api_hosts, interview_mode, pipeline_models, realtime_model
from .job import parse_job_metadata
from .models import build_pipeline, build_realtime_model, realtime_sees_camera
from .plan import (
    QUESTIONS,
    Answer,
    Plan,
    Progress,
    fallback_plan,
    opening_question,
    plan_from_api,
    tool_reply,
)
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
#: When the first planned question is due and the AI plan is still coming,
#: wait this long before using Lynx's own questions.
PLAN_WAIT_SECONDS = 8
#: Camera frames sent to the pipeline's LLM fit in this box (pixels).
FRAME_SIZE = 512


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


class LatestFrame:
    """The candidate's newest camera frame, for the pipeline's LLM."""

    def __init__(self) -> None:
        self.frame: rtc.VideoFrame | None = None
        self._stream: rtc.VideoStream | None = None
        self._task: asyncio.Task[None] | None = None

    def watch(self, track: rtc.Track) -> None:
        self.close()
        # capacity=1: only the newest frame matters.
        stream = rtc.VideoStream(track, capacity=1)
        self._stream = stream

        async def read() -> None:
            async for event in stream:
                self.frame = event.frame

        self._task = asyncio.create_task(read())

    def take(self) -> rtc.VideoFrame | None:
        frame, self.frame = self.frame, None
        return frame

    def close(self) -> None:
        if self._task:
            self._task.cancel()
        if self._stream:
            asyncio.create_task(self._stream.aclose())
        self._stream, self._task = None, None


class Interviewer(Agent):
    def __init__(
        self,
        prompt: str,
        on_next: Callable[[Answer], Awaitable[str]],
        on_finish: Callable[[], None],
        frames: LatestFrame | None = None,
    ) -> None:
        super().__init__(instructions=prompt)
        self._on_next = on_next
        self._on_finish = on_finish
        self._frames = frames

    @function_tool
    async def next_question(
        self,
        context: RunContext,
        previous_answer: Literal["strong", "adequate", "weak", "none"],
    ) -> str:
        """Gets the next main question. Call it when the candidate says they are
        ready (previous_answer "none"), then after each answer and its follow-ups.

        Args:
            previous_answer: Your read of their answer to the last main question:
                "strong" (clear, specific and correct, with an example), "adequate"
                (fine but general or partly correct), "weak" (vague, wrong, off
                topic or "I don't know"), or "none" before the first question.
        """
        return await self._on_next(previous_answer)

    @function_tool
    async def finish_interview(self, context: RunContext) -> str:
        """Call this once you have said goodbye: when next_question said that was
        the last question, when you were told time is up, or when the candidate
        clearly asked to stop."""
        self._on_finish()
        return "The interview is ending. Don't say anything else."

    async def on_user_turn_completed(
        self, turn_ctx: llm.ChatContext, new_message: llm.ChatMessage
    ) -> None:
        # Pipeline mode: the LLM sees the camera as one frame per answer.
        frame = self._frames.take() if self._frames else None
        if frame is not None:
            new_message.content.append(
                llm.ImageContent(
                    image=frame, inference_width=FRAME_SIZE, inference_height=FRAME_SIZE
                )
            )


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


async def resolve_plan(task: "asyncio.Task[dict[str, Any]]", track: str) -> Plan:
    """The AI plan if it arrives in time and fits, else Lynx's own questions."""
    try:
        raw = await asyncio.wait_for(asyncio.shield(task), timeout=PLAN_WAIT_SECONDS)
        return plan_from_api(raw)
    except Exception as error:  # timeout, API refusal, a plan that doesn't fit
        task.cancel()
        log.warning("using Lynx's own questions: %s", type(error).__name__)
        return fallback_plan(track)


def make_next_question(
    progress: Progress,
    plan_task: "asyncio.Task[dict[str, Any]]",
    track: str,
    publish: Callable[[int], Awaitable[None]],
) -> Callable[[Answer], Awaitable[str]]:
    """next_question's behaviour: the plan, the difficulty, the counter."""

    async def on_next(previous: Answer) -> str:
        if progress.needs_plan:
            progress.plan = await resolve_plan(plan_task, track)
        question = progress.next(previous)
        if question is not None:
            await publish(question.n)
        return tool_reply(question, progress.plan)

    return on_next


async def run_interview(
    ctx: JobContext,
    api_factory: Callable[..., LynxApi] = LynxApi,
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
) -> None:
    job = parse_job_metadata(ctx.job.metadata, api_hosts())
    api = api_factory(job)
    outcome = Outcome()
    transcript = Transcript()
    progress: Progress | None = None
    plan_task: asyncio.Task[dict[str, Any]] | None = None
    frames: LatestFrame | None = None

    async def report(_reason: str = "") -> None:
        if plan_task and not plan_task.done():
            plan_task.cancel()
        if frames:
            frames.close()
        try:
            await api.finished(
                outcome.status,
                transcript.entries(),
                int(transcript.elapsed()),
                outcome.reason,
                progress.report() if progress else None,
            )
        except Exception:  # the API keeps the interview as abandoned after an hour
            log.exception("couldn't report interview %s", job.interview_id)
        finally:
            await api.aclose()

    ctx.add_shutdown_callback(report)

    try:
        context: InterviewContext = await api.context()
        mode = interview_mode()
        session_args: dict[str, Any]
        if mode == "pipeline":
            pipeline = pipeline_models()
            model_name, sees_camera = pipeline.name, True
            session_args = build_pipeline(pipeline)
        else:
            spec = realtime_model()
            model_name, sees_camera = spec.name, realtime_sees_camera(spec)
            session_args = {"llm": build_realtime_model(spec)}

        # The plan is built while Lynx welcomes the candidate and asks the
        # opening question; it is needed from question 2.
        plan_task = asyncio.create_task(api.plan())
        # Read a failure here even if no planned question is ever asked
        # (resolve_plan logs it), so asyncio doesn't warn about it.
        plan_task.add_done_callback(lambda t: t.cancelled() or t.exception())
        await ctx.connect()
        try:
            participant = await asyncio.wait_for(
                ctx.wait_for_participant(identity=context.candidate_identity),
                timeout=NO_SHOW_SECONDS,
            )
        except TimeoutError:
            outcome.end("no_show", "candidate_never_joined")
            ctx.shutdown("no_show")
            return

        if mode == "pipeline":
            frames = LatestFrame()
            watched = frames

            def _watch(track: rtc.Track, who: rtc.RemoteParticipant) -> None:
                if track.kind == rtc.TrackKind.KIND_VIDEO and who.identity == participant.identity:
                    watched.watch(track)

            for publication in participant.track_publications.values():
                if publication.track is not None:
                    _watch(publication.track, participant)
            ctx.room.on(
                "track_subscribed",
                lambda track, _publication, who: _watch(track, who),
            )

        session = AgentSession(**session_args)
        planned = context.minutes * 60
        progress = Progress(opening=opening_question(context.track), elapsed=transcript.elapsed)

        async def publish(n: int) -> None:
            # The room shows "Question n of 6" (apps/web reads these attributes).
            with contextlib.suppress(Exception):
                await ctx.room.local_participant.set_attributes(
                    {"lynx.question": str(n), "lynx.questions": str(QUESTIONS)}
                )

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
                instructions(context, sees_camera=sees_camera),
                on_next=make_next_question(progress, plan_task, context.track, publish),
                on_finish=lambda: outcome.end("completed", "finished_by_lynx"),
                frames=frames,
            ),
            room=ctx.room,
            room_options=room_io.RoomOptions(
                participant_identity=context.candidate_identity,
                # Realtime models take the camera natively; the pipeline reads
                # frames itself (LatestFrame).
                video_input=mode == "realtime" and sees_camera,
            ),
        )
        await api.started(model_name)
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

import json

import httpx
import pytest

from interview_agent.api import InterviewContext, LynxApi
from interview_agent.config import RealtimeModelSpec
from interview_agent.job import InterviewJob
from interview_agent.models import build_realtime_model, realtime_sees_camera
from interview_agent.prompts import TRACK_LABELS, instructions
from interview_agent.session import Outcome
from interview_agent.transcript import MAX_TEXT, Transcript

JOB = InterviewJob(
    interview_id="0f8fad5b-d9cb-469f-a165-70867728950e",
    api_url="https://lynx-api-silk.vercel.app",
    key="k" * 32,
)


def context(track: str = "behavioral") -> InterviewContext:
    return InterviewContext(
        kind="practice", track=track, first_name="Asha", minutes=12, candidate_identity="c-1"
    )


# Transcript ------------------------------------------------------------------


def test_transcript_keeps_both_sides_with_their_time() -> None:
    now = [100.0]
    t = Transcript(clock=lambda: now[0])
    now[0] = 103.25
    t.add("assistant", " Welcome, Asha. ")
    now[0] = 110.0
    t.add("user", "Thanks, I'm ready.")
    t.add("system", "hidden")
    t.add("user", "   ")
    t.add("user", "x" * (MAX_TEXT + 50))
    assert t.entries()[:2] == [
        {"role": "interviewer", "text": "Welcome, Asha.", "at": 3.2},
        {"role": "candidate", "text": "Thanks, I'm ready.", "at": 10.0},
    ]
    assert len(t) == 3 and len(str(t.entries()[2]["text"])) == MAX_TEXT
    assert t.elapsed() == 10.0


# Prompts ---------------------------------------------------------------------


@pytest.mark.parametrize("track", list(TRACK_LABELS))
def test_every_track_has_a_complete_prompt(track: str) -> None:
    text = instructions(context(track))
    assert "Asha" in text and "12 minutes" in text and TRACK_LABELS[track] in text
    assert "{" not in text and "}" not in text
    assert "finish_interview" in text


def test_the_prompt_says_whether_lynx_sees_the_camera() -> None:
    assert "You can see their camera" in instructions(context())
    blind = instructions(context(), sees_camera=False)
    assert "can't see their camera" in blind and "You can see" not in blind
    assert "next_question" in blind


def test_a_job_interview_names_the_job_and_who_answers_about_it() -> None:
    job = InterviewContext(
        kind="job",
        track="job",
        first_name="Asha",
        minutes=12,
        candidate_identity="c-1",
        job_title="  Backend   Engineer, Payments ",
        job_company="Harbour Pay",
    )
    text = instructions(job)
    assert "this interview is for one job, Backend Engineer, Payments at Harbour Pay." in text
    assert "You are Lynx, not Harbour Pay" in text and "job interview" in text
    long_title = instructions(
        InterviewContext("practice", "job", None, 12, "c-1", job_title="x" * 500)
    )
    assert "x" * 120 + "." in long_title and "x" * 121 not in long_title
    assert "not the company" in long_title


def test_unknown_tracks_are_refused() -> None:
    with pytest.raises(ValueError, match="unknown track"):
        instructions(context("astrology"))


# API client ------------------------------------------------------------------


async def test_the_client_reads_the_context_with_the_key() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(
            200,
            json={
                "kind": "verification",
                "track": "technical",
                "firstName": "Asha",
                "minutes": 12,
                "candidateIdentity": "candidate-1",
            },
        )

    api = LynxApi(JOB, transport=httpx.MockTransport(handler), retry_delay=0)
    got = await api.context()
    await api.aclose()
    assert got == InterviewContext("verification", "technical", "Asha", 12, "candidate-1")
    assert str(seen[0].url) == (
        "https://lynx-api-silk.vercel.app/agent/interviews/0f8fad5b-d9cb-469f-a165-70867728950e"
        "/context"
    )
    assert seen[0].headers["authorization"] == f"Bearer {JOB.key}"


async def test_a_job_interviews_context_carries_the_job() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "kind": "job",
                "track": "job",
                "firstName": None,
                "minutes": 12,
                "candidateIdentity": "candidate-1",
                "job": {"jobId": "j-1", "title": "ICU Staff Nurse", "company": "Gulf Care"},
            },
        )

    api = LynxApi(JOB, transport=httpx.MockTransport(handler), retry_delay=0)
    got = await api.context()
    await api.aclose()
    assert (got.job_title, got.job_company, got.first_name) == (
        "ICU Staff Nurse",
        "Gulf Care",
        None,
    )


async def test_reports_are_retried_on_server_errors_only() -> None:
    calls: list[dict[str, object]] = []

    def flaky(request: httpx.Request) -> httpx.Response:
        calls.append(json.loads(request.content))
        return httpx.Response(503 if len(calls) == 1 else 204)

    api = LynxApi(JOB, transport=httpx.MockTransport(flaky), retry_delay=0)
    await api.finished("completed", [{"role": "candidate", "text": "Hi", "at": 1.0}], 700, "x" * 80)
    assert len(calls) == 2
    assert calls[1] == {
        "status": "completed",
        "transcript": [{"role": "candidate", "text": "Hi", "at": 1.0}],
        "durationS": 700,
        "reason": "x" * 60,
    }

    await api.finished("completed", [], 700, "time_limit", {"source": "fallback"})
    assert calls[-1]["plan"] == {"source": "fallback"}

    refused = LynxApi(
        JOB, transport=httpx.MockTransport(lambda _r: httpx.Response(401)), retry_delay=0
    )
    with pytest.raises(httpx.HTTPStatusError):
        await refused.started("google:gemini-3.8-live")


# Session pieces --------------------------------------------------------------


async def test_the_first_ending_wins() -> None:
    outcome = Outcome()
    outcome.end("completed", "finished_by_lynx")
    outcome.end("failed", "agent_error")
    assert (outcome.status, outcome.reason) == ("completed", "finished_by_lynx")
    assert outcome.finished.is_set()


def test_the_model_is_gemini_live_with_compression(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GOOGLE_API_KEY", "test-key")  # nothing is called
    model = build_realtime_model(RealtimeModelSpec("google", "gemini-3.8-live", "Puck"))
    assert model._opts.context_window_compression.sliding_window is not None  # type: ignore[union-attr]
    # Lynx waits for next_question's answer before speaking.
    assert str(model._opts.tool_behavior).endswith("BLOCKING")  # type: ignore[union-attr]
    with pytest.raises(ValueError, match="unsupported"):
        build_realtime_model(RealtimeModelSpec("azure", "gpt-realtime"))


def test_openai_realtime_can_replace_gemini(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")  # nothing is called
    spec = RealtimeModelSpec("openai", "gpt-realtime", "marin")
    assert build_realtime_model(spec).capabilities.audio_output
    assert realtime_sees_camera(spec)
    # LiveKit Inference's realtime models don't take video.
    assert not realtime_sees_camera(RealtimeModelSpec("livekit", "openai/gpt-realtime"))

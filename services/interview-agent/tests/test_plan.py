import asyncio
from typing import Any

import httpx
import pytest

from interview_agent import session
from interview_agent.api import LynxApi
from interview_agent.config import interview_mode, pipeline_models
from interview_agent.job import InterviewJob
from interview_agent.plan import (
    EASIER,
    HARDER,
    QUESTIONS,
    STAGES,
    STANDARD,
    Progress,
    fallback_plan,
    opening_question,
    plan_from_api,
    tool_reply,
)
from interview_agent.prompts import TRACK_LABELS

JOB = InterviewJob(
    interview_id="0f8fad5b-d9cb-469f-a165-70867728950e",
    api_url="https://lynx-api-silk.vercel.app",
    key="k" * 32,
)


def api_plan(**changes: object) -> dict[str, Any]:
    """A plan as apps/api sends it (camelCase), for a synthetic candidate."""
    questions = [
        {
            "stage": stage,
            "topic": f"Topic {i}",
            "easier": f"Easier {i}?",
            "standard": f"Standard {i}?",
            "harder": f"Harder {i}?",
        }
        for i, stage in enumerate(STAGES, start=2)
    ]
    return {
        "fieldOfWork": "Data analytics",
        "level": "fresher",
        "strengths": ["SQL"],
        "gaps": ["No work experience"],
        "claims": ["cut report time by 40%"],
        "questions": questions,
    } | changes


# Lynx's own questions --------------------------------------------------------


@pytest.mark.parametrize("track", list(TRACK_LABELS))
def test_every_track_has_an_opening_and_five_fallback_questions(track: str) -> None:
    assert opening_question(track).startswith("Tell me about yourself")
    plan = fallback_plan(track)
    assert plan.source == "fallback"
    assert tuple(q.stage for q in plan.questions) == STAGES
    for q in plan.questions:
        for text in (q.easier, q.standard, q.harder):
            assert 0 < len(text.split()) <= 30, text


# The AI plan -----------------------------------------------------------------


def test_the_api_plan_is_read() -> None:
    plan = plan_from_api(api_plan())
    assert plan.source == "ai" and plan.field_of_work == "Data analytics"
    assert plan.questions[0].at(EASIER) == "Easier 2?"
    assert plan.questions[0].at(HARDER) == "Harder 2?"
    assert plan.as_report()["fieldOfWork"] == "Data analytics"


QS = api_plan()["questions"]


@pytest.mark.parametrize(
    "broken",
    [
        {"questions": []},
        {"questions": QS[::-1]},  # wrong order
        {"questions": [*QS[:4], {**QS[4], "harder": " "}]},  # an empty version
    ],
)
def test_a_plan_that_does_not_fit_is_refused(broken: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        plan_from_api(api_plan(**broken))


# Progress and adaptive difficulty --------------------------------------------


def test_six_questions_with_the_level_following_the_answers() -> None:
    now = [0.0]
    progress = Progress(opening="Tell me about yourself.", elapsed=lambda: now[0])
    first = progress.next("none")
    assert first is not None and (first.n, first.stage, first.level) == (1, "opening", STANDARD)
    assert progress.needs_plan

    progress.plan = plan_from_api(api_plan())
    levels = []
    for read in ("strong", "strong", "strong", "weak", "adequate"):
        now[0] += 60
        question = progress.next(read)  # type: ignore[arg-type]
        assert question is not None
        levels.append(question.level)
    # standard -> harder, capped at harder, then down one and held.
    assert levels == [HARDER, HARDER, HARDER, STANDARD, STANDARD]
    assert progress.next("weak") is None
    assert progress.n == QUESTIONS

    report = progress.report()
    assert report is not None and report["source"] == "ai"
    assert [a["n"] for a in report["asked"]] == [1, 2, 3, 4, 5, 6]
    assert report["asked"][1] == {
        "n": 2,
        "topic": "Topic 2",
        "level": HARDER,
        "previous": "strong",
        "at": 60.0,
    }


def test_weak_answers_make_questions_easier_but_not_below_easier() -> None:
    progress = Progress(opening="Hi", elapsed=lambda: 0.0, plan=fallback_plan("technical"))
    progress.next("none")
    levels = [q.level for q in (progress.next("weak"), progress.next("weak")) if q]
    assert levels == [EASIER, EASIER]


def test_no_plan_means_nothing_to_report() -> None:
    progress = Progress(opening="Hi", elapsed=lambda: 0.0)
    progress.next("none")
    assert progress.report() is None
    with pytest.raises(RuntimeError):
        progress.next("strong")


def test_the_tool_reply_guides_the_model_without_scripting_it() -> None:
    plan = plan_from_api(api_plan())
    progress = Progress(opening="Hi", elapsed=lambda: 0.0, plan=plan)
    progress.next("none")
    reply = tool_reply(progress.next("adequate"), plan)
    assert reply.startswith("Question 2 of 6 (about their CV, standard level).")
    assert '"Standard 2?"' in reply and "cut report time by 40%" in reply
    assert "next_question" in reply
    assert "finish_interview" in tool_reply(None, plan)


# The session's side ----------------------------------------------------------


async def test_a_late_or_broken_plan_falls_back_to_lynx_questions(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(session, "PLAN_WAIT_SECONDS", 0.01)

    async def never() -> dict[str, Any]:
        await asyncio.sleep(60)
        return api_plan()

    slow = asyncio.create_task(never())
    plan = await session.resolve_plan(slow, "behavioral")
    assert plan.source == "fallback"
    await asyncio.sleep(0)
    assert slow.cancelled()

    async def broken() -> dict[str, Any]:
        return api_plan(questions=[])

    assert (await session.resolve_plan(asyncio.create_task(broken()), "technical")).source == (
        "fallback"
    )


async def test_next_question_uses_the_plan_and_publishes_the_counter() -> None:
    async def ready() -> dict[str, Any]:
        return api_plan()

    published: list[int] = []

    async def publish(n: int) -> None:
        published.append(n)

    progress = Progress(opening="Tell me about yourself.", elapsed=lambda: 0.0)
    on_next = session.make_next_question(
        progress, asyncio.create_task(ready()), "technical", publish
    )
    assert "Tell me about yourself." in await on_next("none")
    assert progress.plan is None  # the opening needs no plan
    assert '"Harder 2?"' in await on_next("strong")
    assert progress.plan is not None and progress.plan.source == "ai"
    for read in ("adequate",) * 4:
        await on_next(read)  # type: ignore[arg-type]
    assert "last question" in await on_next("adequate")
    assert published == [1, 2, 3, 4, 5, 6]


async def test_the_plan_is_asked_for_once() -> None:
    calls: list[httpx.Request] = []

    def failing(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return httpx.Response(502, json={"error": "plan_failed"})

    api = LynxApi(JOB, transport=httpx.MockTransport(failing), retry_delay=0)
    with pytest.raises(httpx.HTTPStatusError):
        await api.plan()
    await api.aclose()
    assert len(calls) == 1 and calls[0].url.path.endswith("/plan")


# Modes -----------------------------------------------------------------------


def test_realtime_is_the_default_mode() -> None:
    assert interview_mode({}) == "realtime"
    assert interview_mode({"LYNX_INTERVIEW_MODE": " Pipeline "}) == "pipeline"
    with pytest.raises(ValueError):
        interview_mode({"LYNX_INTERVIEW_MODE": "telepathy"})


def test_the_pipeline_models_come_from_the_registry() -> None:
    spec = pipeline_models({})
    assert {spec.stt.provider, spec.llm.provider, spec.tts.provider} == {"livekit"}
    assert spec.name.startswith("pipeline:")
    swapped = pipeline_models({"LYNX_MODEL_INTERVIEW_LLM": "livekit:openai/gpt-5.4-mini"})
    assert swapped.llm.model == "openai/gpt-5.4-mini"

import pytest
from fastapi import HTTPException
from pydantic_ai import Agent
from pydantic_ai.exceptions import ModelHTTPError
from pydantic_ai.messages import ModelMessage, ModelResponse, TextPart
from pydantic_ai.models.function import AgentInfo, FunctionModel

from lynx_ai import tasks
from lynx_ai.registry import ModelRegistry, TaskModels
from lynx_ai.tasks import is_transient, run_task


def _flaky(failures: list[int]) -> Agent[None, str]:
    """Fails with the given HTTP statuses first, then answers."""

    def respond(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        if failures:
            raise ModelHTTPError(failures.pop(0), "test-model")
        return ModelResponse(parts=[TextPart("done")])

    return Agent(FunctionModel(respond))


async def test_retries_once_after_a_rate_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(tasks, "RETRY_SECONDS", 0)
    output, usage = await run_task("ping", _flaky([429]), "hi")
    assert output == "done"
    assert usage.task == "ping"


async def test_gives_up_after_a_second_rate_limit_or_other_errors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(tasks, "RETRY_SECONDS", 0)
    with pytest.raises(HTTPException):
        await run_task("ping", _flaky([429, 429]), "hi")
    with pytest.raises(HTTPException):
        await run_task("ping", _flaky([500]), "hi")


def test_retries_only_brief_problems() -> None:
    overloaded = ModelHTTPError(503, "a")
    per_minute = ModelHTTPError(429, "a", body={"error": {"details": [{"retryDelay": "20s"}]}})
    daily = ModelHTTPError(429, "a", body={"error": {"details": [{"retryDelay": "31966s"}]}})
    assert is_transient(overloaded)
    assert is_transient(per_minute)
    assert is_transient(ModelHTTPError(429, "a"))
    assert not is_transient(daily)
    assert not is_transient(ModelHTTPError(500, "a"))
    assert is_transient(ExceptionGroup("chain", [daily, overloaded]))
    assert not is_transient(ExceptionGroup("chain", [daily, daily]))


def test_a_tasks_limits_become_model_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    registry = ModelRegistry(
        {
            "quick": TaskModels("quick", "google:a", timeout_s=10, thinking="minimal"),
            "plain": TaskModels("plain", "google:a"),
        }
    )
    monkeypatch.setattr(tasks, "get_registry", lambda: registry)
    assert tasks.model_settings("quick") == {
        "timeout": 10,
        "thinking": "minimal",
        "openai_reasoning_effort": "low",
    }
    assert tasks.model_settings("plain") == {}

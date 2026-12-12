import json
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from pydantic_ai import Agent, DeferredToolRequests
from pydantic_ai.messages import (
    ModelMessage,
    ModelRequest,
    ModelResponse,
    ToolCallPart,
    ToolReturnPart,
    UserPromptPart,
)
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, DeltaToolCalls, FunctionModel
from pydantic_ai.toolsets import ExternalToolset

from lynx_ai.app import app
from lynx_ai.lynx_chat import (
    ChatContext,
    ChatMessage,
    ToolStep,
    get_lynx_chat_agent,
    render_context,
    to_history,
)
from lynx_ai.lynx_tools import ARGS, tool_definitions

CONTEXT = {
    "first_name": "Asha",
    "page": "/app/opportunities",
    "today": "2026-12-11",
    "profile": {
        "target_roles": ["Data Analyst"],
        "countries": ["United Arab Emirates", "Germany"],
        "experience_level": "Entry level",
        "pathways": ["First job"],
    },
    "facts": [{"id": "a1b2c3d4", "category": "skill", "text": "Uses SQL and Power BI"}],
}


def _streaming_agent(
    chunks: list[str], seen: list[list[ModelMessage]] | None = None, fail_after: int | None = None
) -> Agent[None, str]:
    async def stream(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | DeltaToolCalls]:
        if seen is not None:
            seen.append(messages)
        for index, chunk in enumerate(chunks):
            if fail_after is not None and index == fail_after:
                raise RuntimeError("provider dropped the stream")
            yield chunk

    return Agent(FunctionModel(stream_function=stream), output_type=str, instructions="persona")


def _events(text: str) -> list[dict[str, Any]]:
    return [json.loads(line) for line in text.splitlines() if line]


def _body(**overrides: Any) -> dict[str, Any]:
    return {
        "context": CONTEXT,
        "messages": [{"role": "user", "content": "Which country suits a data analyst?"}],
        **overrides,
    }


def test_streams_text_then_usage(client: TestClient, auth_headers: dict[str, str]) -> None:
    app.dependency_overrides[get_lynx_chat_agent] = lambda: _streaming_agent(
        ["Both fit. ", "The UAE has ", "more entry roles."]
    )

    res = client.post("/v1/lynx/chat", json=_body(), headers=auth_headers)

    assert res.status_code == 200, res.text
    assert res.headers["content-type"].startswith("application/x-ndjson")
    events = _events(res.text)
    text = "".join(e["delta"] for e in events if e["type"] == "text")
    assert text == "Both fit. The UAE has more entry roles."
    assert events[-1]["type"] == "done"
    assert events[-1]["usage"]["task"] == "lynx_chat"


def test_sends_the_history_and_the_context(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    seen: list[list[ModelMessage]] = []
    app.dependency_overrides[get_lynx_chat_agent] = lambda: _streaming_agent(["Sure."], seen)
    messages = [
        {"role": "assistant", "content": "A leftover reply from before"},
        {"role": "user", "content": "Find me roles in Dubai"},
        {"role": "assistant", "content": "Which field?"},
        {"role": "user", "content": "Data"},
    ]

    res = client.post("/v1/lynx/chat", json=_body(messages=messages), headers=auth_headers)

    assert res.status_code == 200, res.text
    sent = seen[0]
    # History starts with the person's message; the leftover reply is dropped.
    first = sent[0]
    assert isinstance(first, ModelRequest)
    assert any(
        isinstance(p, UserPromptPart) and p.content == "Find me roles in Dubai" for p in first.parts
    )
    assert isinstance(sent[1], ModelResponse)
    last = sent[-1]
    assert isinstance(last, ModelRequest)
    assert any(isinstance(p, UserPromptPart) and p.content == "Data" for p in last.parts)
    assert "Asha" in (last.instructions or "")
    assert "Uses SQL and Power BI" in (last.instructions or "")


def test_a_model_that_fails_before_answering_is_a_502(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    app.dependency_overrides[get_lynx_chat_agent] = lambda: _streaming_agent(
        ["never"], fail_after=0
    )

    res = client.post("/v1/lynx/chat", json=_body(), headers=auth_headers)

    assert res.status_code == 502
    assert "provider dropped" not in res.text


def test_a_model_that_stops_halfway_ends_with_an_error_event(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    app.dependency_overrides[get_lynx_chat_agent] = lambda: _streaming_agent(
        ["The UAE ", "has more", "never sent"], fail_after=2
    )

    res = client.post("/v1/lynx/chat", json=_body(), headers=auth_headers)

    assert res.status_code == 200
    events = _events(res.text)
    assert events[0] == {"type": "text", "delta": "The UAE "}
    assert events[-1] == {"type": "error"}
    assert "provider dropped" not in res.text


def test_needs_the_token_and_a_question_last(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    app.dependency_overrides[get_lynx_chat_agent] = lambda: _streaming_agent(["x"])
    assert client.post("/v1/lynx/chat", json=_body()).status_code == 401
    ends_with_reply = _body(
        messages=[
            {"role": "user", "content": "Hi"},
            {"role": "assistant", "content": "Hello"},
        ]
    )
    res = client.post("/v1/lynx/chat", json=ends_with_reply, headers=auth_headers)
    assert res.status_code == 422
    too_many = _body(messages=[{"role": "user", "content": "x"}] * 41)
    assert client.post("/v1/lynx/chat", json=too_many, headers=auth_headers).status_code == 422


def test_render_context_lists_the_profile_and_facts() -> None:
    text = render_context(ChatContext.model_validate(CONTEXT))
    assert "First name: Asha" in text
    assert "Countries they're interested in: United Arab Emirates, Germany" in text
    assert "- [a1b2c3d4] (skill) Uses SQL and Power BI" in text
    # Missing answers leave no empty line behind.
    assert "Education:" not in text

    empty = render_context(ChatContext.model_validate({"today": "2026-12-11"}))
    assert "First name: not given" in empty
    assert "They haven't filled in their profile yet." in empty
    assert "Nothing yet." in empty


def test_to_history_skips_the_question_itself() -> None:
    history = to_history(
        [
            ChatMessage(role="user", content="One"),
            ChatMessage(role="assistant", content="Two"),
            ChatMessage(role="user", content="Three"),
        ]
    )
    assert len(history) == 2


def _tool_agent(seen: list[list[ModelMessage]]) -> Agent[None, str | DeferredToolRequests]:
    """Calls find_jobs first; once it has the result, answers from it."""

    async def stream(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | DeltaToolCalls]:
        seen.append(messages)
        returned = [
            part
            for part in messages[-1].parts
            if isinstance(messages[-1], ModelRequest) and isinstance(part, ToolReturnPart)
        ]
        if returned:
            content = json.loads(returned[0].model_response_str())
            yield f"I found {content['jobs'][0]['title']}."
        else:
            yield "Let me look. "
            yield {
                0: DeltaToolCall(
                    name="find_jobs",
                    json_args='{"query": "data analyst", "limit": 3}',
                    tool_call_id="call_1",
                )
            }

    return Agent(
        FunctionModel(stream_function=stream),
        output_type=[str, DeferredToolRequests],
        instructions="persona",
        toolsets=[ExternalToolset(tool_definitions())],
    )


def test_a_tool_call_ends_the_stream_for_the_api_to_run(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    seen: list[list[ModelMessage]] = []
    app.dependency_overrides[get_lynx_chat_agent] = lambda: _tool_agent(seen)

    res = client.post("/v1/lynx/chat", json=_body(), headers=auth_headers)

    assert res.status_code == 200, res.text
    events = _events(res.text)
    assert [e["type"] for e in events] == ["text", "tool_calls", "done"]
    assert events[0]["delta"] == "Let me look. "
    assert events[1]["calls"] == [
        {"id": "call_1", "name": "find_jobs", "args": {"query": "data analyst", "limit": 3}}
    ]


def test_continues_from_the_steps_without_a_new_prompt(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    seen: list[list[ModelMessage]] = []
    app.dependency_overrides[get_lynx_chat_agent] = lambda: _tool_agent(seen)
    step = {
        "text": "Let me look. ",
        "calls": [{"id": "call_1", "name": "find_jobs", "args": {"query": "data analyst"}}],
        "results": [{"id": "call_1", "content": {"jobs": [{"title": "Data Analyst at Acme"}]}}],
    }

    res = client.post("/v1/lynx/chat", json=_body(steps=[step]), headers=auth_headers)

    assert res.status_code == 200, res.text
    events = _events(res.text)
    assert "".join(e["delta"] for e in events if e["type"] == "text") == (
        "I found Data Analyst at Acme."
    )
    assert all(e["type"] != "tool_calls" for e in events)
    messages = seen[0]
    # The question, Lynx's tool call, then the result; no prompt added after it.
    assert isinstance(messages[0], ModelRequest)
    assert any(isinstance(p, UserPromptPart) for p in messages[0].parts)
    assert isinstance(messages[1], ModelResponse)
    assert isinstance(messages[1].parts[-1], ToolCallPart)
    assert isinstance(messages[2], ModelRequest)
    assert isinstance(messages[2].parts[0], ToolReturnPart)
    assert messages[2].parts[0].tool_name == "find_jobs"


def test_refuses_a_step_whose_results_dont_match_its_calls(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    app.dependency_overrides[get_lynx_chat_agent] = lambda: _tool_agent([])
    step = {
        "calls": [{"id": "call_1", "name": "read_cv", "args": {}}],
        "results": [{"id": "call_2", "content": "no"}],
    }

    res = client.post("/v1/lynx/chat", json=_body(steps=[step]), headers=auth_headers)

    assert res.status_code == 422


def test_history_with_steps_keeps_the_question() -> None:
    messages = [ChatMessage(role="user", content="Any jobs?")]
    step = ToolStep.model_validate(
        {
            "calls": [{"id": "c1", "name": "read_cv", "args": {}}],
            "results": [{"id": "c1", "content": {"cv": None}}],
        }
    )

    history = to_history(messages, [step])

    assert len(history) == 3
    assert isinstance(history[0], ModelRequest)
    assert isinstance(history[1], ModelResponse)
    assert history[1].parts == [ToolCallPart(tool_name="read_cv", args={}, tool_call_id="c1")]


def test_tool_definitions_match_their_argument_models() -> None:
    names = [tool.name for tool in tool_definitions()]
    assert names == list(ARGS)
    for tool in tool_definitions():
        assert tool.parameters_json_schema == ARGS[tool.name].model_json_schema()
        assert tool.description


def test_tool_arguments_follow_the_shared_contract() -> None:
    """The API checks the same examples with zod (packages/shared/src/lynx.test.ts)."""
    fixture_path = (
        Path(__file__).parents[3] / "packages" / "shared" / "fixtures" / "lynx-tools.json"
    )
    tools = json.loads(fixture_path.read_text(encoding="utf-8"))["tools"]
    assert sorted(tools) == sorted(ARGS)
    for name, examples in tools.items():
        for args in examples["valid"]:
            ARGS[name].model_validate(args)
        for args in examples["invalid"]:
            with pytest.raises(ValidationError):
                ARGS[name].model_validate(args)

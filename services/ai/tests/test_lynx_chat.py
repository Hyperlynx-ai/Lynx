import json
from collections.abc import AsyncIterator
from typing import Any

from fastapi.testclient import TestClient
from pydantic_ai import Agent
from pydantic_ai.messages import ModelMessage, ModelRequest, ModelResponse, UserPromptPart
from pydantic_ai.models.function import AgentInfo, DeltaToolCalls, FunctionModel

from lynx_ai.app import app
from lynx_ai.lynx_chat import (
    ChatContext,
    ChatMessage,
    get_lynx_chat_agent,
    render_context,
    to_history,
)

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
    "facts": [{"category": "skill", "text": "Uses SQL and Power BI"}],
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
    assert "- [skill] Uses SQL and Power BI" in text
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

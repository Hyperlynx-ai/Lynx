import json
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from pydantic_ai import Agent, DeferredToolRequests
from pydantic_ai.messages import ModelMessage, ModelRequest
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, DeltaToolCalls, FunctionModel
from pydantic_ai.toolsets import ExternalToolset

from lynx_ai.app import app
from lynx_ai.lynx_recruiter import (
    ARGS,
    RecruiterContext,
    get_lynx_recruiter_agent,
    render_context,
    tool_definitions,
)

CONTEXT = {
    "first_name": "Rana",
    "page": "/recruiter/jobs",
    "today": "2026-12-12",
    "company": {"name": "Example Health", "status": "approved", "about": "Three clinics."},
}


def test_the_recruiter_chat_sends_the_company_and_the_recruiter_tools(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    seen: list[tuple[list[ModelMessage], AgentInfo]] = []

    async def stream(
        messages: list[ModelMessage], info: AgentInfo
    ) -> AsyncIterator[str | DeltaToolCalls]:
        seen.append((messages, info))
        yield "Let me check."
        yield {1: DeltaToolCall(name="my_jobs", json_args='{"status": null}', tool_call_id="c1")}

    app.dependency_overrides[get_lynx_recruiter_agent] = lambda: Agent(
        FunctionModel(stream_function=stream),
        output_type=[str, DeferredToolRequests],
        instructions="persona",
        toolsets=[ExternalToolset(tool_definitions())],
    )
    body = {"context": CONTEXT, "messages": [{"role": "user", "content": "How are my jobs?"}]}
    res = client.post("/v1/lynx/recruiter/chat", json=body, headers=auth_headers)
    events = [json.loads(line) for line in res.text.splitlines() if line]
    assert [event["type"] for event in events] == ["text", "tool_calls", "done"]
    assert events[1]["calls"] == [{"id": "c1", "name": "my_jobs", "args": {"status": None}}]
    messages, info = seen[0]
    assert [tool.name for tool in info.function_tools] == list(ARGS)
    request = messages[-1]
    assert isinstance(request, ModelRequest)
    assert "Company: Example Health (approved)" in (request.instructions or "")


def test_needs_the_service_token(client: TestClient) -> None:
    body = {"context": CONTEXT, "messages": [{"role": "user", "content": "Hello"}]}
    assert client.post("/v1/lynx/recruiter/chat", json=body).status_code == 401


def test_render_context_says_where_the_company_stands() -> None:
    pending = {**CONTEXT, "company": {"name": "Example Health", "status": "pending"}}
    text = render_context(RecruiterContext.model_validate(pending))
    assert "Example Health (waiting for the Hyperlynx team's approval)" in text
    assert "About the company" not in text
    none = render_context(RecruiterContext.model_validate({"today": "2026-12-12"}))
    assert "First name: not given" in none
    assert "haven't set up their company" in none


def test_tool_definitions_match_their_argument_models() -> None:
    assert [tool.name for tool in tool_definitions()] == list(ARGS)
    for tool in tool_definitions():
        assert tool.parameters_json_schema == ARGS[tool.name].model_json_schema()
        assert tool.description


def test_tool_arguments_follow_the_shared_contract() -> None:
    """The API checks the same examples with zod (packages/shared/src/lynx.test.ts)."""
    path = Path(__file__).parents[3] / "packages/shared/fixtures/lynx-recruiter-tools.json"
    tools = json.loads(path.read_text(encoding="utf-8"))["tools"]
    assert sorted(tools) == sorted(ARGS)
    for name, examples in tools.items():
        for args in examples["valid"]:
            ARGS[name].model_validate(args)
        for args in examples["invalid"]:
            with pytest.raises(ValidationError):
                ARGS[name].model_validate(args)

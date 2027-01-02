"""Recruiter search: reading the query, embedding it, and Lynx's re-ranking (6.2)."""

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic_ai import Agent
from pydantic_ai.messages import ModelMessage, ModelResponse, ToolCallPart, UserPromptPart
from pydantic_ai.models.function import AgentInfo, FunctionModel

from lynx_ai.app import app
from lynx_ai.jobs.countries import find_countries
from lynx_ai.search import query as query_module
from lynx_ai.search.query import QueryEmbedder, get_query_embedder, read_query
from lynx_ai.search.rerank import CandidateRerank, get_candidate_rerank_agent


def test_find_countries_reads_every_place_in_order() -> None:
    assert find_countries("React devs in Dubai or Abu Dhabi, also Germany") == ["AE", "DE"]
    assert find_countries("UK or Ireland") == ["GB", "IE"]
    # City names that are everyday words are not places in free text.
    assert find_countries("nice to have: cork boards") == []
    assert find_countries("a woman who can help us") == []
    assert find_countries(None) == []


@pytest.mark.parametrize(
    ("query", "text", "countries", "min_years", "verified"),
    [
        (
            "React developer in Dubai or Berlin, 3+ years, verified",
            "React developer",
            ["AE", "DE"],
            3,
            True,
        ),
        (
            "Senior accountant, at least 7 years, ACCA, based in Abu Dhabi",
            "Senior accountant, ACCA",
            ["AE"],
            7,
            False,
        ),
        ("Data analyst 2-4 years of experience, SQL", "Data analyst, SQL", [], 2, False),
        ("Lynx verified sales manager 10 yrs exp KSA", "sales manager", ["SA"], 10, True),
        ("over 10 years in fintech", "fintech", [], 10, False),
        ("marketing intern UK and Ireland", "marketing intern", ["GB", "IE"], None, False),
        ("head of sales", "head of sales", [], None, False),
        ("", "", [], None, False),
    ],
)
def test_read_query(
    query: str, text: str, countries: list[str], min_years: float | None, verified: bool
) -> None:
    read = read_query(query)
    assert read.text == text
    assert read.countries == countries
    assert read.min_years == min_years
    assert read.verified_only is verified
    assert read.ignored == []


@pytest.mark.parametrize(
    ("query", "text", "ignored"),
    [
        ("young female nurse in Riyadh", "nurse", ["young", "female"]),
        ("male Indian driver aged 25-35", "driver", ["male", "indian", "aged 25-35"]),
        ("Python engineer over 30 years old", "Python engineer", ["over 30 years old"]),
        ("married Muslim teacher, no kids", "teacher", ["married", "muslim", "no kids"]),
        ("attractive cashier, native speaker", "cashier", ["attractive", "native speaker"]),
    ],
)
def test_read_query_drops_protected_words(query: str, text: str, ignored: list[str]) -> None:
    read = read_query(query)
    assert read.text == text
    assert read.ignored == ignored
    assert read.min_years is None  # "30 years old" is an age, not experience


def test_read_query_keeps_ordinary_words_that_look_close() -> None:
    for query in ("black-box testing, old-school", "mentoring", "management", "Omani market"):
        assert read_query(query).ignored == []


class _Embedder(QueryEmbedder):
    def __init__(self, result: list[float] | None) -> None:
        self.result = result
        self.texts: list[str] = []

    async def __call__(self, text: str) -> list[float] | None:
        self.texts.append(text)
        return self.result


def test_search_query_embeds_what_is_left(client: TestClient, auth_headers: dict[str, str]) -> None:
    embedder = _Embedder([0.1] * 768)
    app.dependency_overrides[get_query_embedder] = lambda: embedder

    res = client.post(
        "/v1/search/query",
        json={"query": "young React developer in Dubai, 3+ years"},
        headers=auth_headers,
    )

    assert res.status_code == 200, res.text
    body = res.json()
    assert embedder.texts == ["React developer"]
    assert body["text"] == "React developer"
    assert body["countries"] == ["AE"]
    assert body["min_years"] == 3
    assert body["ignored"] == ["young"]
    assert len(body["embedding"]) == 768
    assert body["usage"]["task"] == "candidate_query"


def test_search_query_answers_without_an_embedding(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    app.dependency_overrides[get_query_embedder] = lambda: _Embedder(None)
    res = client.post("/v1/search/query", json={"query": "nurse"}, headers=auth_headers)
    assert res.status_code == 200
    assert res.json()["embedding"] is None
    assert res.json()["usage"]["model"] == "none"


def test_search_query_needs_the_service_token(client: TestClient) -> None:
    assert client.post("/v1/search/query", json={"query": "nurse"}).status_code == 401


def test_search_query_limits_the_query(client: TestClient, auth_headers: dict[str, str]) -> None:
    res = client.post("/v1/search/query", json={"query": "x" * 301}, headers=auth_headers)
    assert res.status_code == 422


async def test_embedder_returns_none_without_a_key_or_on_errors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert await QueryEmbedder()("nurse") is None  # no GOOGLE_API_KEY in tests

    monkeypatch.setenv("GOOGLE_API_KEY", "test-key")
    seen: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append({"auth": request.headers["x-goog-api-key"], "body": request.read()})
        return httpx.Response(503)

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        query_module.httpx,
        "AsyncClient",
        lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw),
    )
    assert await QueryEmbedder()("nurse") is None
    assert seen[0]["auth"] == "test-key"
    assert b"task: search result | query: nurse" in seen[0]["body"]

    def good(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"embeddings": [{"values": [0.5] * 768}]})

    monkeypatch.setattr(
        query_module.httpx,
        "AsyncClient",
        lambda **kw: real_client(transport=httpx.MockTransport(good), **kw),
    )
    assert await QueryEmbedder()("nurse") == [0.5] * 768
    assert await QueryEmbedder()("") is None


def _rerank_agent(seen: list[ModelMessage], items: list[dict]) -> Agent[None, CandidateRerank]:
    def respond(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        seen.extend(messages)
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, {"items": items})])

    return Agent(FunctionModel(respond), output_type=CandidateRerank)


RERANK_BODY = {
    "query": "React developer",
    "job": {"title": "Frontend Engineer", "description": "React and TypeScript.\n\nRemote."},
    "candidates": [
        "Target roles: Frontend Developer\nSkills: React, TypeScript",
        "Target roles: Nurse\nSkills: Critical care",
    ],
}


def test_rerank_returns_one_verdict_per_candidate(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    seen: list[ModelMessage] = []
    items = [
        {"candidate": 2, "fit": 10, "reason": "No  frontend experience."},
        {"candidate": 1, "fit": 88, "reason": "React and TypeScript match."},
        {"candidate": 1, "fit": 5, "reason": "A duplicate."},
        {"candidate": 7, "fit": 99, "reason": "Not in the list."},
    ]
    app.dependency_overrides[get_candidate_rerank_agent] = lambda: _rerank_agent(seen, items)

    res = client.post("/v1/search/rerank", json=RERANK_BODY, headers=auth_headers)

    assert res.status_code == 200, res.text
    body = res.json()
    assert body["items"] == [
        {"candidate": 1, "fit": 88, "reason": "React and TypeScript match."},
        {"candidate": 2, "fit": 10, "reason": "No frontend experience."},
    ]
    assert body["usage"]["task"] == "candidate_rerank"
    prompt = str(next(p for m in seen for p in m.parts if isinstance(p, UserPromptPart)).content)
    assert "<search>\nReact developer\n</search>" in prompt
    assert "Title: Frontend Engineer\nReact and TypeScript. Remote." in prompt
    assert "1. Target roles: Frontend Developer | Skills: React, TypeScript" in prompt
    assert "2. Target roles: Nurse | Skills: Critical care" in prompt


def test_rerank_validates_input(client: TestClient, auth_headers: dict[str, str]) -> None:
    app.dependency_overrides[get_candidate_rerank_agent] = lambda: _rerank_agent([], [])
    too_many = {**RERANK_BODY, "candidates": ["x"] * 31}
    assert client.post("/v1/search/rerank", json=too_many, headers=auth_headers).status_code == 422
    none = {**RERANK_BODY, "candidates": []}
    assert client.post("/v1/search/rerank", json=none, headers=auth_headers).status_code == 422
    assert client.post("/v1/search/rerank", json=RERANK_BODY).status_code == 401

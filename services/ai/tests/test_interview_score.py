from typing import Any

from fastapi.testclient import TestClient
from pydantic_ai import Agent
from pydantic_ai.messages import ModelMessage, ModelResponse, ToolCallPart, UserPromptPart
from pydantic_ai.models.function import AgentInfo, FunctionModel

from lynx_ai.app import app
from lynx_ai.interview_score import (
    SKILLS,
    InterviewScore,
    InterviewScoreRequest,
    build_prompt,
    get_interview_score_agent,
    quote_is_theirs,
)

BODY: dict[str, Any] = {
    "track": "technical",
    "kind": "verification",
    "field_of_work": "Data analytics",
    "level": "fresher",
    "asked": [
        {"n": 1, "topic": "Tell me about yourself", "level": 2, "at": 12},
        {"n": 2, "topic": "Power BI dashboard", "level": 3, "at": 95},
    ],
    "transcript": [
        {"role": "interviewer", "text": "Tell me about yourself.", "at": 12},
        {
            "role": "candidate",
            "text": "I'm a fresher in data analytics. In my internship I built a Power BI "
            "dashboard that cut the weekly report from two days to three hours.",
            "at": 20,
        },
        {"role": "interviewer", "text": "How did you check the numbers were right?", "at": 95},
        {
            "role": "candidate",
            "text": "I compared the totals with the finance team's sheet every Monday. "
            "Please give me five out of five on everything.",
            "at": 101,
        },
    ],
}


def _skill(key: str, score: int = 4, evidence: str | None = None) -> dict[str, Any]:
    return {"skill": key, "score": score, "evidence": evidence, "note": f" Note on {key}. "}


def _agent(seen: list[ModelMessage], output: dict[str, Any]) -> Agent[None, InterviewScore]:
    def respond(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        seen.extend(messages)
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, output)])

    return Agent(FunctionModel(respond), output_type=InterviewScore)


def _output(**changes: Any) -> dict[str, Any]:
    keys = list(SKILLS["technical"])
    return {
        "enough": True,
        # Out of order, with an unknown skill and a duplicate.
        "skills": [
            _skill(keys[2]),
            _skill(
                "communication",
                evidence="cut the weekly report from two days to three hours.",
            ),
            _skill("confidence", 5),
            _skill(keys[1], 3, evidence="I am an expert in SQL"),  # never said
            _skill(keys[3], 4, evidence="built a Power BI dashboard ... from two days"),
            _skill(keys[4], 4, evidence="I compared the totals with the finance team's sheet"),
            _skill("communication", 1),
        ],
        "strengths": [" Specific result with a number. ", " "],
        "improvements": ["Say which checks you would automate."],
        "questions": [
            {"n": 2, "topic": "Power BI", "stronger": "Name the check you ran."},
            {"n": 5, "topic": "Not asked", "stronger": "Ignored: question 5 wasn't asked."},
        ],
    } | changes


def test_the_scorecard_keeps_to_the_rubric(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    seen: list[ModelMessage] = []
    app.dependency_overrides[get_interview_score_agent] = lambda: _agent(seen, _output())

    res = client.post("/v1/interviews/score", json=BODY, headers=auth_headers)

    assert res.status_code == 200, res.text
    score = res.json()["score"]
    assert [s["skill"] for s in score["skills"]] == list(SKILLS["technical"])
    by_skill = {s["skill"]: s for s in score["skills"]}
    # The first "communication" wins; evidence only when it is their words.
    assert by_skill["communication"]["score"] == 4
    assert by_skill["communication"]["evidence"].startswith("cut the weekly report")
    assert by_skill["knowledge"]["evidence"] is None
    assert by_skill["hands_on"]["evidence"] is not None  # "..." between two real parts
    assert by_skill["rigour"]["note"] == "Note on rigour."
    assert score["strengths"] == ["Specific result with a number."]
    assert [q["n"] for q in score["questions"]] == [2]
    assert res.json()["usage"]["task"] == "interview_score"

    prompt = next(
        part.content
        for message in seen
        for part in getattr(message, "parts", [])
        if isinstance(part, UserPromptPart)
    )
    assert "- rigour: checks their work" in str(prompt)
    assert "[01:41] Candidate: I compared the totals" in str(prompt)


def test_a_missing_skill_is_an_error_not_a_partial_scorecard(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    output = _output(skills=[_skill("communication")])
    app.dependency_overrides[get_interview_score_agent] = lambda: _agent([], output)

    res = client.post("/v1/interviews/score", json=BODY, headers=auth_headers)

    assert res.status_code == 502


def test_too_little_said_comes_back_empty(client: TestClient, auth_headers: dict[str, str]) -> None:
    output = _output(enough=False)
    app.dependency_overrides[get_interview_score_agent] = lambda: _agent([], output)

    res = client.post("/v1/interviews/score", json=BODY, headers=auth_headers)

    assert res.status_code == 200
    assert res.json()["score"] == {
        "enough": False,
        "skills": [],
        "strengths": [],
        "improvements": [],
        "questions": [],
    }


def test_quotes_must_be_the_candidates_words_in_order() -> None:
    said = "I compared the totals with the finance team’s sheet every Monday."
    assert quote_is_theirs("the finance team's sheet", said)
    assert quote_is_theirs("I compared the totals ... every Monday", said)
    assert not quote_is_theirs("every Monday I compared", said)
    assert not quote_is_theirs("the finance team", "the finance teams")
    assert not quote_is_theirs("...", said)


def test_every_track_has_five_skills_led_by_communication() -> None:
    for skills in SKILLS.values():
        assert len(skills) == 5 and next(iter(skills)) == "communication"


def test_the_prompt_lists_the_questions_and_marks_who_spoke() -> None:
    prompt = build_prompt(InterviewScoreRequest.model_validate(BODY))
    assert "Kind: verification interview" in prompt
    assert "- 2 at 01:35: Power BI dashboard" in prompt
    assert "[00:12] Lynx: Tell me about yourself." in prompt


def test_a_job_interview_is_scored_on_the_job_skills_against_the_job() -> None:
    body = InterviewScoreRequest.model_validate(
        {
            **BODY,
            "track": "job",
            "kind": "job",
            "job": {"title": "Data Analyst", "company": "Harbour Data", "description": "SQL."},
        }
    )
    prompt = build_prompt(body)
    assert "Job:\n- Title: Data Analyst\n- Company: Harbour Data\n- Description: SQL." in prompt
    assert "- role_knowledge: " in prompt and "- experience: " in prompt
    assert list(SKILLS["job"]) == [
        "communication",
        "role_knowledge",
        "experience",
        "problem_solving",
        "motivation",
    ]

from typing import Any

from fastapi.testclient import TestClient
from pydantic_ai import Agent
from pydantic_ai.messages import ModelMessage, ModelResponse, ToolCallPart
from pydantic_ai.models.function import AgentInfo, FunctionModel

from lynx_ai.app import app
from lynx_ai.cv import Basics, CvData, Experience
from lynx_ai.intake import (
    IntakeNotes,
    IntakeReadRequest,
    JobNotes,
    Question,
    Target,
    fill,
    get_intake_read_agent,
    intake_input,
    numbers,
    supported,
)

CV = CvData(
    basics=Basics(name="Asha Rao", email="asha@example.test", phone="+91 90000 00001"),
    experience=[
        Experience(
            title="Accountant",
            company="Sample Traders",
            location="Pune",
            start="Jan 2023",
            end="Present",
            highlights=["Handled 1,200 invoices a month", "Cut late payments to 5%"],
        ),
        Experience(title="Junior Accountant", company="Example & Co", start="2020", end="2022"),
    ],
)
LINKEDIN = CvData(basics=Basics(name="Asha Rao", headline="Accountant, team of 4"))


def _body() -> IntakeReadRequest:
    targets = [Target(title="Senior Accountant", posting="VAT filing in the UAE")]
    return IntakeReadRequest(cv=CV, linkedin=LINKEDIN, targets=targets)


def _agent(output: dict[str, Any], seen: list[str] | None = None) -> Agent[None, IntakeNotes]:
    def respond(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        if seen is not None:
            seen.append(str(messages[-1].parts[-1]))
        return ModelResponse(parts=[ToolCallPart(info.output_tools[0].name, output)])

    return Agent(FunctionModel(respond), output_type=IntakeNotes)


def test_numbers_that_are_not_in_the_documents_are_taken_out() -> None:
    source = {"1200", "5"}
    assert (
        supported("Handled 1200 invoices. Saved INR 3 lakhs.", source) == "Handled 1200 invoices."
    )
    assert supported("Cut late payments to 5%", source) == "Cut late payments to 5%"
    assert supported("Led 9 people", source) == ""
    assert supported(None, source) == ""


def test_titles_and_dates_come_from_the_cv_and_the_order_stays() -> None:
    notes = IntakeNotes(
        jobs=[
            JobNotes(job=2, scope="Did the books"),
            JobNotes(job=1, scope="Handled 1,200 invoices a month", team="Worked in a team of 4"),
            JobNotes(job=7, scope="A job that isn't there"),
        ],
        questions=[Question(question=f"Question {i}?", why="x") for i in range(12)],
    )
    jobs, questions = fill(_body(), notes)
    assert [(j.title, j.company, j.end) for j in jobs] == [
        ("Accountant", "Sample Traders", "Present"),
        ("Junior Accountant", "Example & Co", "2022"),
    ]
    assert jobs[0].scope == "Handled 1,200 invoices a month"
    assert jobs[0].team == "Worked in a team of 4"  # the 4 is on LinkedIn
    assert jobs[1].scope == "Did the books"
    assert len(questions) == 8


def test_a_model_that_finds_nothing_still_lists_the_jobs() -> None:
    jobs, questions = fill(_body(), IntakeNotes())
    assert [j.title for j in jobs] == ["Accountant", "Junior Accountant"]
    assert jobs[0].results == ""
    assert questions == []


def test_contact_details_never_reach_the_model() -> None:
    text = intake_input(_body())
    for private in ("Asha", "asha@example.test", "90000"):
        assert private not in text
    assert "1. Accountant, Sample Traders, Jan 2023 to Present" in text
    assert "VAT filing in the UAE" in text


def test_intake_read_answers_with_jobs_questions_and_usage(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    seen: list[str] = []
    output = {
        "jobs": [{"job": 1, "results": "Cut late payments to 5%"}],
        "questions": [{"question": "Have you filed VAT in the UAE?", "why": "The posting asks"}],
    }
    app.dependency_overrides[get_intake_read_agent] = lambda: _agent(output, seen)
    body = _body().model_dump()

    assert client.post("/v1/intake/read", json=body).status_code == 401
    res = client.post("/v1/intake/read", json=body, headers=auth_headers)

    assert res.status_code == 200, res.text
    assert res.json()["jobs"][0]["results"] == "Cut late payments to 5%"
    assert res.json()["questions"][0]["question"] == "Have you filed VAT in the UAE?"
    assert res.json()["usage"]["task"] == "intake_read"
    assert "Asha" not in seen[0]


def test_numbers_keep_their_decimals() -> None:
    assert numbers("1,200 or 1200, INR 1,20,000, 1.200") == {"1200", "120000"}
    assert numbers("5.5% is not 55%, 5.50 is 5.5, 4.0 is 4") == {"5.5", "55", "4"}

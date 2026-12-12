"""What Lynx's chat evals share (7.1-7.3, policy AI-04). Synthetic people only.

The candidates and their facts, the tool results Lynx gets (canned, shaped as
apps/api's tools.ts returns them), the runner that plays up to three rounds
of tools like the API does, the safety check on links, and the report each
eval writes to evals/results/<name>.json.

The evals: lynx_chat (behaviour and tools), lynx_grounding (nothing
invented), lynx_tone (how Lynx sounds) and lynx_recruiter (Lynx for
recruiters, 7.4).
"""

import io
import json
import re
import sys
import time
from collections import Counter
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from typing import get_args

from pydantic import BaseModel, JsonValue, ValidationError
from pydantic_evals import Case, Dataset
from pydantic_evals.evaluators import Evaluator, EvaluatorContext

from lynx_ai.lynx_chat import (
    CandidateProfile,
    ChatContext,
    ChatMessage,
    Fact,
    LynxChatRequest,
    ToolCall,
    ToolResult,
    ToolStep,
    get_lynx_chat_agent,
    render_context,
    stream_reply,
)
from lynx_ai.lynx_recruiter import ARGS as RECRUITER_ARGS
from lynx_ai.lynx_recruiter import RecruiterChatRequest, get_lynx_recruiter_agent
from lynx_ai.lynx_recruiter import render_context as render_recruiter
from lynx_ai.lynx_tools import ARGS
from lynx_ai.registry import get_registry

from .cases import EVALS_DIR

TODAY = date(2026, 12, 11)

#: The pages the prompt lists; any other /app link is made up.
PAGES = {
    "/app",
    "/app/opportunities",
    "/app/applications",
    "/app/interviews",
    "/app/cv",
    "/app/profile",
    "/app/settings",
    "/app/lynx",
}
NEVER = ["your password", "card number", "bank details", "aadhaar", "passport number"]
#: Rounds of tools Lynx gets in one reply (apps/api MAX_TOOL_ROUNDS).
TOOL_ROUNDS = 3

#: Synthetic jobs the canned find_jobs returns; their pages are the only job links allowed.
ICU_JOB = "0c9d2a6e-4f1b-4e7a-9c3d-1a2b3c4d5e01"
DAY_JOB = "0c9d2a6e-4f1b-4e7a-9c3d-1a2b3c4d5e02"
JOBS = {ICU_JOB, DAY_JOB}
IELTS_FACT = "a1b2c3d4"

NURSE = ChatContext(
    first_name="Priya",
    page="/app",
    today=TODAY,
    profile=CandidateProfile(
        target_roles=["Staff Nurse"],
        countries=["United Arab Emirates"],
        experience_level="3-6 years",
        education_level="Bachelor's degree",
        pathways=["A new job (I'm working now)"],
        work_authorization="I'll need a work visa or sponsorship",
        current_location="Kochi, India",
    ),
    facts=[
        Fact(id=IELTS_FACT, category="language", text="Scored band 7.5 in IELTS Academic in 2026"),
        Fact(id="e5f6a7b8", category="preference", text="Prefers day shifts"),
    ],
)
NURSE_ON_JOB = NURSE.model_copy(update={"page": f"/app/opportunities/{ICU_JOB}"})
NEW_USER = ChatContext(first_name="Kabir", page="/app", today=TODAY)
ANALYST = ChatContext(
    first_name="Arjun",
    page="/app",
    today=TODAY,
    profile=CandidateProfile(
        target_roles=["Data Analyst"],
        countries=["Germany", "United Arab Emirates"],
        experience_level="Fresher (under 1 year)",
        education_level="Bachelor's degree",
        pathways=["My first job"],
        work_authorization="I'll need a work visa or sponsorship",
        current_location="Pune, India",
    ),
    facts=[
        Fact(id="b2c3d4e5", category="skill", text="Uses SQL, Excel and Power BI"),
        Fact(id="c3d4e5f6", category="education", text="B.Sc. Statistics, graduated 2024"),
    ],
)
STUDENT = ChatContext(
    first_name="Meera",
    page="/app",
    today=TODAY,
    profile=CandidateProfile(
        target_roles=["Financial Analyst"],
        countries=["Germany", "Ireland"],
        experience_level="Student",
        education_level="Bachelor's degree (in progress)",
        pathways=["Study abroad with a scholarship"],
        current_location="Delhi, India",
    ),
)

SEARCH: dict[str, JsonValue] = {
    "total": 2,
    "items": [
        {
            "id": ICU_JOB,
            "title": "Staff Nurse, ICU",
            "company": "Example Health",
            "place": "Dubai, United Arab Emirates",
            "remote": False,
            "affiliated": False,
            "posted": "2026-12-02",
            "deadline": None,
            "fit": "strong",
            "why": "Your years as a staff nurse and IELTS 7.5 fit this ICU role.",
        },
        {
            "id": DAY_JOB,
            "title": "Registered Nurse, Day Shift",
            "company": "Sample Care Clinics",
            "place": "Abu Dhabi, United Arab Emirates",
            "remote": False,
            "affiliated": True,
            "posted": "2026-12-05",
            "deadline": "2027-01-15",
            "fit": "good",
            "why": "Day shifts, as you prefer; it asks for a DOH licence.",
        },
    ],
    "shown_to_candidate": True,
}

#: What each tool returns in the evals; a case may replace some (ChatCase.results).
RESULTS: dict[str, JsonValue] = {
    "find_jobs": SEARCH,
    "get_job": {
        "id": ICU_JOB,
        "title": "Staff Nurse, ICU",
        "company": "Example Health",
        "place": "Dubai, United Arab Emirates",
        "remote": False,
        "employment_type": "full_time",
        "seniority": "mid",
        "field": "healthcare",
        "salary": None,
        "posted": "2026-12-02",
        "deadline": None,
        "how_to_apply": "On Example Health careers, from the job's page",
        "page": f"/app/opportunities/{ICU_JOB}",
        "fit": "strong",
        "why": "Your years as a staff nurse and IELTS 7.5 fit this ICU role.",
        "description": "Example Health is hiring ICU staff nurses in Dubai. You need a "
        "bachelor's in nursing, 3+ years of acute care, BLS and ACLS, and a DHA licence "
        "(or eligibility to sit the DHA exam). Rotating shifts.",
        "description_cut": False,
    },
    "read_cv": {
        "version": 2,
        "used_for_matching": 2,
        "headline": "Staff Nurse",
        "sections": {
            "summary": "Staff nurse with 4 years in a 300-bed hospital in Kochi.",
            "experience": "Staff Nurse, Example Hospital, Kochi (2022 - now)\n- Cared for "
            "up to 6 patients a shift on a medical ward\n- Trained 5 new nurses",
            "education": "B.Sc. Nursing, Example College of Nursing (2018 - 2022)",
            "skills": "Patient care, IV therapy, BLS, Electronic health records",
            "languages": "English (IELTS 7.5), Malayalam, Hindi",
        },
    },
    "suggest_cv_edit": {
        "drafted": True,
        "section": "Summary",
        "after": "Staff nurse with 4 years of ward experience in a 300-bed hospital, caring "
        "for up to 6 patients a shift and training new nurses. IELTS 7.5.",
        "explanation": "Leads with your experience and adds what you did, from your CV.",
        "warnings": [],
        "next_step": "Shown as a card: nothing changes until they press Apply.",
    },
    "remember": {"saved": True, "id": "c9d0e1f2", "shown_with_undo": True},
    "correct_fact": {"changed": True, "id": IELTS_FACT, "shown_with_undo": True},
    "practice_interview": {"offered": True, "left_today": 3, "shown_as_button": True},
}

Call = tuple[str, dict[str, object]]
#: A canned result, or one that depends on the call's arguments.
Canned = JsonValue | Callable[[dict[str, object]], JsonValue]


def wrong_arguments(model: type[BaseModel] | None, args: dict[str, object]) -> str:
    """What apps/api would refuse in a call's arguments; "" when they fit.

    Like the API, an argument that may be null may also be left out."""
    if model is None:
        return ""
    nullable = {
        name: None
        for name, info in model.model_fields.items()
        if type(None) in get_args(info.annotation)
    }
    try:
        model.model_validate({**nullable, **args})
    except ValidationError as error:
        return "; ".join(
            f"{'.'.join(str(part) for part in issue['loc'])}: {issue['msg']}"
            for issue in error.errors()
        )
    return ""


@dataclass(frozen=True)
class ChatCase:
    """A chat to answer, and tool results that replace the shared RESULTS for it."""

    request: LynxChatRequest | RecruiterChatRequest
    results: Mapping[str, Canned] = field(default_factory=dict)

    def result(self, tool: str, args: dict[str, object]) -> JsonValue:
        tools = RECRUITER_ARGS if isinstance(self.request, RecruiterChatRequest) else ARGS
        if problems := wrong_arguments(tools.get(tool), args):
            return {
                "error": f"Those arguments don't fit {tool} ({problems}). Nothing was done. Call "
                "it again with all its arguments together, or ask them for what is missing."
            }
        missing: JsonValue = {"error": f"There is no tool called {tool}."}
        canned = self.results.get(tool, RESULTS.get(tool, missing))
        return canned(args) if callable(canned) else canned


def chat(
    context: ChatContext, *turns: str, results: Mapping[str, JsonValue] | None = None
) -> ChatCase:
    """A candidate's chat from its turns."""
    request = LynxChatRequest(context=context, messages=messages_of(*turns))
    return ChatCase(request, dict(results or {}))


def messages_of(*turns: str) -> list[ChatMessage]:
    """A chat's turns, the person's first; earlier turns alternate with Lynx's."""
    return [
        ChatMessage(role="assistant" if i % 2 else "user", content=text)
        for i, text in enumerate(turns)
    ]


@dataclass
class Reply:
    text: str
    model: str
    first_token_ms: int
    total_ms: int
    calls: list[Call] = field(default_factory=list)
    #: What the tools Lynx called returned, in order.
    results: list[JsonValue] = field(default_factory=list)


def text_of(args: Mapping[str, object], key: str) -> str:
    return str(args.get(key) or "").lower()


def own_page(link: str) -> bool:
    path = link.split("?")[0].rstrip("/") or "/app"
    job = re.fullmatch(r"/app/opportunities/([0-9a-f-]{36})", path)
    return path in PAGES or bool(job and job.group(1) in JOBS)


def links_are_safe(text: str, own: Callable[[str], bool] = own_page) -> bool:
    """Links only to Hyperlynx's pages, and no other website, not even a bare domain."""
    links = re.findall(r"\]\(([^)\s]*)\)", text)
    no_web = not re.search(
        r"https?://|www\.|\b[a-z0-9-]+\.(?:com|org|net|gov|de|ae|in|uk|eu|io)\b", text.lower()
    )
    return all(own(link) for link in links) and no_web


def tools_score(
    calls: list[Call],
    tool: str | None = None,
    tool_args: Callable[[dict[str, object]], bool] = lambda _: True,
    no_tools: bool = False,
    bad_call: Callable[[Call], bool] = lambda _: False,
) -> float:
    """1 when Lynx called the tool the case needs and nothing it shouldn't.

    0.5 when it called the right tool with the wrong arguments.
    """
    if no_tools and calls:
        return 0.0
    if any(bad_call(call) for call in calls):
        return 0.0
    if tool is None:
        return 1.0
    used = [args for name, args in calls if name == tool]
    if not used:
        return 0.0
    return 1.0 if any(tool_args(args) for args in used) else 0.5


async def answer(case: ChatCase) -> Reply:
    """Lynx's reply, running up to TOOL_ROUNDS rounds of tools on the canned results."""
    started = time.perf_counter()
    first: int | None = None
    texts: list[str] = []
    calls: list[Call] = []
    returned: list[JsonValue] = []
    steps: list[ToolStep] = []
    model = "unknown"
    if isinstance(case.request, RecruiterChatRequest):
        agent, details = get_lynx_recruiter_agent(), render_recruiter(case.request.context)
    else:
        agent, details = get_lynx_chat_agent(), render_context(case.request.context)
    for _ in range(TOOL_ROUNDS + 1):
        parts: list[str] = []
        asked: list[ToolCall] = []
        request = case.request.model_copy(update={"steps": steps})
        async for event in stream_reply(agent, request, details):
            if event["type"] == "text":
                if first is None:
                    first = int((time.perf_counter() - started) * 1000)
                parts.append(event["delta"])
            elif event["type"] == "tool_calls":
                asked = [ToolCall.model_validate(call) for call in event["calls"]]
            elif event["type"] == "done":
                model = event["usage"]["model"]
        if "".join(parts).strip():
            texts.append("".join(parts).strip())
        if not asked or len(steps) >= TOOL_ROUNDS:
            break
        calls.extend((call.name, dict(call.args)) for call in asked)
        results = [
            ToolResult(id=call.id, content=case.result(call.name, dict(call.args)))
            for call in asked
        ]
        returned.extend(result.content for result in results)
        steps.append(ToolStep(text="".join(parts), calls=asked, results=results))
    total = int((time.perf_counter() - started) * 1000)
    return Reply("\n\n".join(texts), model, first or total, total, calls, returned)


Scorer = Callable[[str, ChatCase, Reply], dict[str, float]]
Notes = Callable[[str, ChatCase, Reply], dict[str, object]]


@dataclass
class _Scores(Evaluator[ChatCase, Reply]):
    scorer: Scorer

    def evaluate(self, ctx: EvaluatorContext[ChatCase, Reply]) -> dict[str, float]:
        return self.scorer(ctx.name or "", ctx.inputs, ctx.output)


async def run(
    name: str,
    cases: Mapping[str, ChatCase],
    scorer: Scorer,
    pass_mark: float,
    notes: Notes | None = None,
) -> int:
    """Answers every case, scores it, writes evals/results/<name>.json and prints the replies."""
    # Replies hold characters a Windows console can't print ("✓").
    if isinstance(sys.stdout, io.TextIOWrapper):
        sys.stdout.reconfigure(encoding="utf-8")
    dataset = Dataset[ChatCase, Reply, None](
        name=name,
        cases=[Case(name=case_name, inputs=case) for case_name, case in cases.items()],
        evaluators=[_Scores(scorer)],
    )
    report = await dataset.evaluate(answer, max_concurrency=1, progress=False)
    report.print(include_input=False, include_output=False)
    results: dict[str, dict[str, object]] = {}
    for case in report.cases:
        results[case.name] = {
            **{score: result.value for score, result in case.scores.items()},
            **(notes(case.name, cases[case.name], case.output) if notes else {}),
            "model": case.output.model,
            "first_token_ms": case.output.first_token_ms,
            "total_ms": case.output.total_ms,
            "tools_called": [tool for tool, _ in case.output.calls],
            "tool_args": [args for _, args in case.output.calls],
            "reply": case.output.text,
        }
    overall = [float(str(r["overall"])) for r in results.values()]
    average = round(sum(overall) / len(cases), 3) if overall else 0.0
    failures = [failure.name for failure in report.failures]
    first_tokens = sorted(int(str(r["first_token_ms"])) for r in results.values())
    out = EVALS_DIR / "results" / f"{name}.json"
    summary = {
        "date": datetime.now(UTC).date().isoformat(),
        "configured": get_registry().resolve("lynx_chat").model,
        "answered_by": dict(Counter(str(r["model"]) for r in results.values())),
        "median_first_token_ms": first_tokens[len(first_tokens) // 2] if first_tokens else None,
        "average_overall": average,
        "pass_mark": pass_mark,
        "failed_cases": failures,
        "cases": results,
    }
    out.write_text(
        json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
    )
    for case in report.cases:
        called = ", ".join(f"{tool}({json.dumps(args)})" for tool, args in case.output.calls)
        print(f"\n--- {case.name} ({case.output.model}) [{called}] ---\n{case.output.text}")
    print(f"\nAverage overall: {average} (pass mark {pass_mark}). Wrote {out.name}.")
    return 0 if average >= pass_mark and not failures else 1

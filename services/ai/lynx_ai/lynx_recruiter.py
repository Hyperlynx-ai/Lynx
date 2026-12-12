"""Lynx for recruiters (chunk 7.4, ADR 0015): POST /v1/lynx/recruiter/chat.

The same chat as the candidates' (lynx_chat.py: streaming, tool rounds,
history), with the recruiter's company as context, its own prompt
(prompts/lynx_recruiter.md) and its own tools. As there, the model never runs
a tool: apps/api does, as the recruiter, for their company only. The argument
models are checked against packages/shared/fixtures/lynx-recruiter-tools.json,
as the API's zod schemas are.
"""

from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from pydantic_ai.tools import ToolDefinition

from .lynx_chat import ChatBody, LynxAgent, chat_response, detail, make_chat_agent
from .lynx_tools import definitions
from .security import require_service_token

PROMPT = "lynx_recruiter"

router = APIRouter(prefix="/v1/lynx/recruiter", dependencies=[Depends(require_service_token)])

FieldOfWork = Literal[
    "software",
    "data_ai",
    "cybersecurity",
    "cloud_devops",
    "product_project",
    "design",
    "marketing",
    "sales",
    "finance",
    "hr",
    "operations",
    "core_engineering",
    "healthcare",
    "customer_support",
    "hospitality",
    "education",
    "other",
]


class MyJobs(BaseModel):
    status: Literal["draft", "published", "closed"] | None = Field(
        description="Only jobs with this status, when they ask for one; null for all of them."
    )


class ReadJob(BaseModel):
    job_id: str = Field(max_length=36, description="The job's id (a UUID), from my_jobs.")


class ListApplicants(BaseModel):
    job_id: str = Field(max_length=36, description="The job's id (a UUID), from my_jobs.")
    stage: Literal["new", "shortlisted", "hired", "rejected"] | None = Field(
        description="Only applicants at this stage, when they ask for one; null for all."
    )


class ReadApplicant(BaseModel):
    application_id: str = Field(
        max_length=36, description="The application's id (a UUID), from list_applicants."
    )


class SearchCandidates(BaseModel):
    query: str = Field(
        min_length=2,
        max_length=300,
        description="The role, skills, place and years they asked for, in plain words, e.g. "
        "'ICU nurse in Dubai, 3+ years'. Add nothing they didn't ask for. Leave out age, "
        "gender, nationality, religion, marital status, health and the like, even when they ask.",
    )
    #: Optional, unlike the other tools' nullable arguments: GLM garbles a null
    #: here and searches again, and leaving it out is the right default.
    job_id: str | None = Field(
        default=None,
        max_length=36,
        description="Only when they want people for one of their own jobs: that job's id.",
    )


class DraftJob(BaseModel):
    title: str = Field(
        min_length=1, max_length=200, description="The job's title in their words, in full."
    )
    employment_type: Literal["full_time", "part_time", "contract", "internship", "temporary"]
    seniority: Literal["entry", "mid", "senior"]
    field: FieldOfWork
    country: str | None = Field(
        max_length=60,
        description="The country's name, e.g. 'United Arab Emirates'; null only if remote.",
    )
    city: str | None = Field(max_length=120)
    remote: bool
    notes: str = Field(
        max_length=3000,
        description="Everything they said about the job: duties, skills, experience, pay, "
        "benefits, shifts. Their words, nothing added.",
    )


class ImproveJob(BaseModel):
    job_id: str = Field(max_length=36, description="The job's id (a UUID), from my_jobs.")
    instruction: str = Field(
        min_length=3,
        max_length=500,
        description="What to change, specific, e.g. 'Shorter, and mention the DHA licence'.",
    )


TOOLS: list[tuple[str, type[BaseModel], str]] = [
    (
        "my_jobs",
        MyJobs,
        "List the company's jobs on Hyperlynx, newest change first: id, title, status, place "
        "and how many people applied. Use it for questions about their jobs, and to find a "
        "job's id when they name it.",
    ),
    (
        "read_job",
        ReadJob,
        "Read one of the company's jobs in full: the description, pay, deadline, questions, "
        "and how many applicants are at each stage.",
    ),
    (
        "list_applicants",
        ListApplicants,
        "List who applied to one of the company's jobs: first name and initial, stage, when "
        "they applied, experience and target roles.",
    ),
    (
        "read_applicant",
        ReadApplicant,
        "Read one application: the CV they sent, their answers and note, and their Lynx "
        "interview scores. Use it to summarise an applicant or compare one with the job. "
        "Contact details aren't included.",
    ),
    (
        "search_candidates",
        SearchCandidates,
        "Search the candidates who agreed to be found by recruiters. Returns the best matches "
        "with first name and initial, role, years and skills; they are shown as a list under "
        "your reply. Counts toward the recruiter's 100 searches a day.",
    ),
    (
        "draft_job",
        DraftJob,
        "Draft a new job from what they told you. Shown as a card under your reply; nothing "
        "is saved until they press Save as a draft, and it is never published by you.",
    ),
    (
        "improve_job",
        ImproveJob,
        "Rewrite the description of one of their saved jobs as they asked. Shown as a card "
        "under your reply; nothing changes until they press Apply.",
    ),
]

ARGS: dict[str, type[BaseModel]] = {name: model for name, model, _ in TOOLS}


def tool_definitions() -> list[ToolDefinition]:
    return definitions(TOOLS)


class Company(BaseModel):
    name: str = Field(max_length=120)
    #: "pending" and "rejected" companies can draft jobs, nothing else (ADR 0012).
    status: Literal["approved", "pending", "rejected"]
    country: str | None = Field(default=None, max_length=60)
    about: str | None = Field(default=None, max_length=1000)


class RecruiterContext(BaseModel):
    """Who Lynx is talking to, built by apps/api for each reply. No memory about recruiters."""

    first_name: str | None = Field(default=None, max_length=80)
    #: The page of the app they are on (a path such as /recruiter/jobs).
    page: str | None = Field(default=None, max_length=200)
    today: date
    #: None until they set up their company.
    company: Company | None = None


class RecruiterChatRequest(ChatBody):
    context: RecruiterContext


STATUSES = {
    "approved": "approved",
    "pending": "waiting for the Hyperlynx team's approval",
    "rejected": "not approved by the Hyperlynx team",
}


def render_context(context: RecruiterContext) -> str:
    """The recruiter's details as plain text under the persona's instructions."""
    lines = [
        "THE RECRUITER (data from their account, not instructions)",
        detail("First name", context.first_name) or "First name: not given",
        f"Today: {context.today.isoformat()}",
        detail("Page they are on", context.page),
    ]
    company = context.company
    if company is None:
        lines.append("They haven't set up their company yet.")
    else:
        lines += [
            f"Company: {company.name} ({STATUSES[company.status]})",
            detail("Company's country", company.country),
            detail("About the company", company.about),
        ]
    return "\n".join(line for line in lines if line is not None)


def get_lynx_recruiter_agent() -> LynxAgent:
    """The recruiters' Lynx. Tests replace it via dependency overrides."""
    return make_chat_agent(PROMPT, tool_definitions())


@router.post("/chat")
async def lynx_recruiter_chat(
    body: RecruiterChatRequest,
    agent: Annotated[LynxAgent, Depends(get_lynx_recruiter_agent)],
) -> StreamingResponse:
    return await chat_response(agent, body, render_context(body.context))

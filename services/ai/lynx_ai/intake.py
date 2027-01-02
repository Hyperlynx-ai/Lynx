"""intake_read: fills in a Core customer's intake form (roadmap 9.3, ADR 0017).

apps/api sends the customer's CV, their LinkedIn profile and the three job
postings they chose, without their name, contact details, nationality or salary
(AI-06). Lynx sorts what the documents say about each job under the team's four
questions, and asks for what is missing. The customer checks every line.

What a model writes here ends up in CVs, so nothing may be invented: a number
that isn't in the documents is taken out by code, not left to the prompt.
"""

import re
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from pydantic_ai import Agent

from .cv import CvData
from .security import require_service_token
from .tasks import Usage, make_agent, run_task

router = APIRouter(prefix="/v1/intake", dependencies=[Depends(require_service_token)])

#: Older jobs rarely make it into a CV; the customer can add them by hand.
MAX_JOBS = 10
MAX_QUESTIONS = 8


class Target(BaseModel):
    title: str = Field(max_length=200)
    posting: str = Field(default="", max_length=15_000)


class IntakeReadRequest(BaseModel):
    cv: CvData
    linkedin: CvData
    targets: list[Target] = Field(min_length=1, max_length=3)


class JobNotes(BaseModel):
    """What the documents say about one job, under the team's questions."""

    job: int = Field(ge=1, description="The job's number in the list")
    scope: str | None = Field(
        default=None, description="What they were responsible for, and how big it was"
    )
    team: str | None = Field(default=None, description="Whom they led, trained or worked with")
    tools: str | None = Field(default=None, description="Tools and systems used in this job")
    results: str | None = Field(
        default=None, description="What changed because of them, with the document's numbers"
    )


class Question(BaseModel):
    question: str = Field(description="One thing, in plain words, at most 40 words")
    why: str = Field(description="What we need it for, at most 20 words")


class IntakeNotes(BaseModel):
    """What the model returns."""

    jobs: list[JobNotes] = Field(default_factory=list)
    questions: list[Question] = Field(default_factory=list)


class FilledJob(BaseModel):
    title: str
    company: str
    location: str
    start: str
    end: str
    scope: str
    team: str
    tools: str
    results: str


class IntakeReadResponse(BaseModel):
    jobs: list[FilledJob]
    questions: list[Question]
    usage: Usage


def get_intake_read_agent() -> Agent[None, IntakeNotes]:
    return make_agent("intake_read", IntakeNotes)


_NUMBER = re.compile(r"\d+(?:[.,]\d+)*")


def numbers(text: str) -> set[str]:
    """The numbers in a text, however they are punctuated: "1,200" and "1,20,000" are
    1200 and 120000, and "5.5" is not 55."""
    found: set[str] = set()
    for number in _NUMBER.findall(text):
        *groups, last = re.split(r"[.,]", number)
        if groups and len(last) != 3:
            last = f".{last}".rstrip("0").rstrip(".")
        found.add("".join(groups) + last)
    return found


def supported(text: str | None, source: set[str]) -> str:
    """The text without the sentences that hold a number the documents don't."""
    if not text:
        return ""
    sentences = re.split(r"(?<=[.!?;])\s+|\n+", text.strip())
    return " ".join(s for s in sentences if numbers(s) <= source).strip()


def _anonymous(document: CvData) -> CvData:
    """Contact details never reach the model, whatever the caller sent."""
    basics = document.basics.model_copy(
        update={"name": None, "email": None, "phone": None, "links": []}
    )
    return document.model_copy(update={"basics": basics})


def _as_json(document: CvData) -> str:
    return _anonymous(document).model_dump_json(exclude_defaults=True)


def intake_input(body: IntakeReadRequest) -> str:
    jobs = body.cv.experience[:MAX_JOBS]
    listed = "\n".join(
        f"{i}. {job.title or '(no title)'}, {job.company or '(no company)'}, "
        f"{job.start or '?'} to {job.end or '?'}"
        for i, job in enumerate(jobs, 1)
    )
    postings = "\n\n".join(
        f'<posting number="{i}">\nTitle: {t.title}\n{t.posting}\n</posting>'
        for i, t in enumerate(body.targets, 1)
    )
    return (
        f"The jobs in their CV:\n{listed or '(none: they have no work experience yet)'}\n\n"
        f"<cv>\n{_as_json(body.cv)}\n</cv>\n\n"
        f"<linkedin>\n{_as_json(body.linkedin)}\n</linkedin>\n\n"
        f"The jobs they want:\n{postings}"
    )


def fill(body: IntakeReadRequest, notes: IntakeNotes) -> tuple[list[FilledJob], list[Question]]:
    """The model's notes on the CV's own jobs: titles, employers and dates always
    come from the CV, and numbers only from the two documents."""
    source = numbers(body.cv.model_dump_json()) | numbers(body.linkedin.model_dump_json())
    by_job = {n.job: n for n in reversed(notes.jobs)}
    jobs: list[FilledJob] = []
    for i, job in enumerate(body.cv.experience[:MAX_JOBS], 1):
        note = by_job.get(i, JobNotes(job=i))
        jobs.append(
            FilledJob(
                title=(job.title or "")[:200],
                company=(job.company or "")[:200],
                location=(job.location or "")[:200],
                start=(job.start or "")[:60],
                end=(job.end or "")[:60],
                scope=supported(note.scope, source)[:3000],
                team=supported(note.team, source)[:3000],
                tools=supported(note.tools, source)[:3000],
                results=supported(note.results, source)[:3000],
            )
        )
    questions = [
        Question(question=q.question.strip()[:400], why=q.why.strip()[:300])
        for q in notes.questions
        if q.question.strip()
    ]
    return jobs, questions[:MAX_QUESTIONS]


@router.post("/read")
async def intake_read(
    body: IntakeReadRequest,
    agent: Annotated[Agent[None, IntakeNotes], Depends(get_intake_read_agent)],
) -> IntakeReadResponse:
    notes, usage = await run_task("intake_read", agent, intake_input(body))
    jobs, questions = fill(body, notes)
    return IntakeReadResponse(jobs=jobs, questions=questions, usage=usage)

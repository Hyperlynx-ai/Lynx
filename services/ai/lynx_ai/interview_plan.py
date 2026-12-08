"""interview_plan: the questions for one interview (roadmap 5.3).

apps/api sends the candidate's profile and CV (no name or contact details)
when Lynx starts an interview; the model returns five questions, each in an
easier, a standard and a harder version, plus what to explore. The
interview agent asks them one at a time and moves between the versions as
the candidate answers (adaptive difficulty), falling back to its own plan if
this call fails. A job interview (5.7) also sends the job: its questions test
what the job description asks for.
"""

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, model_validator
from pydantic_ai import Agent

from .security import require_service_token
from .tasks import Usage, make_agent, run_task

router = APIRouter(prefix="/v1/interviews", dependencies=[Depends(require_service_token)])

Track = Literal["behavioral", "technical", "global_fit", "career_coach", "job"]
Stage = Literal["cv", "track", "motivation"]
Level = Literal["student", "fresher", "junior", "mid", "senior"]

#: The order of the five planned questions (after the opening question).
STAGES: tuple[Stage, ...] = ("cv", "cv", "track", "track", "motivation")


class PlannedQuestion(BaseModel):
    stage: Stage
    topic: str = Field(max_length=100, description="What it is about, a few words")
    easier: str = Field(max_length=300, description="For a candidate who struggled; <= 30 words")
    standard: str = Field(max_length=300, description="For their level; <= 30 words")
    harder: str = Field(max_length=300, description="For a strong candidate; <= 30 words")


class InterviewPlan(BaseModel):
    field_of_work: str = Field(max_length=80, description="Their field, a few words")
    level: Level
    strengths: list[str] = Field(default_factory=list, max_length=4)
    gaps: list[str] = Field(default_factory=list, max_length=3)
    claims: list[str] = Field(default_factory=list, max_length=2)
    questions: list[PlannedQuestion] = Field(
        min_length=5, max_length=5, description="cv, cv, track, track, motivation"
    )


def tidy(plan: InterviewPlan) -> InterviewPlan:
    """Puts the questions in the planned stage order (stable within a stage),
    trims spaces and drops empty list items. The model sometimes reorders."""
    order = {stage: n for n, stage in enumerate(dict.fromkeys(STAGES))}
    questions = [
        q.model_copy(
            update={
                "topic": q.topic.strip(),
                "easier": q.easier.strip(),
                "standard": q.standard.strip(),
                "harder": q.harder.strip(),
            }
        )
        for q in sorted(plan.questions, key=lambda q: order[q.stage])
    ]

    def clean(items: list[str]) -> list[str]:
        return [i.strip() for i in items if i.strip()]

    return plan.model_copy(
        update={
            "field_of_work": plan.field_of_work.strip(),
            "strengths": clean(plan.strengths),
            "gaps": clean(plan.gaps),
            "claims": clean(plan.claims),
            "questions": questions,
        }
    )


class Role(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    company: str | None = Field(default=None, max_length=200)
    start: str | None = Field(default=None, max_length=40)
    end: str | None = Field(default=None, max_length=40)
    highlights: list[str] = Field(default_factory=list, max_length=5)


class Study(BaseModel):
    degree: str | None = Field(default=None, max_length=200)
    field: str | None = Field(default=None, max_length=200)
    institution: str | None = Field(default=None, max_length=200)
    end: str | None = Field(default=None, max_length=40)


class Work(BaseModel):
    name: str | None = Field(default=None, max_length=200)
    technologies: list[str] = Field(default_factory=list, max_length=12)
    highlights: list[str] = Field(default_factory=list, max_length=3)


class Background(BaseModel):
    """What apps/api sends about the candidate: never their name, email,
    phone, links or location (policy PRIV-01, data minimisation)."""

    target_roles: list[str] = Field(default_factory=list, max_length=10)
    countries: list[str] = Field(default_factory=list, max_length=30)
    experience_level: str | None = Field(default=None, max_length=40)
    education_level: str | None = Field(default=None, max_length=40)
    pathways: list[str] = Field(default_factory=list, max_length=10)
    headline: str | None = Field(default=None, max_length=300)
    summary: str | None = Field(default=None, max_length=1500)
    skills: list[str] = Field(default_factory=list, max_length=60)
    experience: list[Role] = Field(default_factory=list, max_length=8)
    education: list[Study] = Field(default_factory=list, max_length=5)
    projects: list[Work] = Field(default_factory=list, max_length=6)
    achievements: list[str] = Field(default_factory=list, max_length=8)
    certifications: list[str] = Field(default_factory=list, max_length=10)
    facts: list[str] = Field(default_factory=list, max_length=20)


class JobBrief(BaseModel):
    """The job a job interview is about (5.7), as its company or the source
    published it. apps/api shortens the description."""

    title: str = Field(max_length=300)
    company: str | None = Field(default=None, max_length=200)
    description: str | None = Field(default=None, max_length=8000)


#: The part of a job description the prompts include (the start says the most).
JOB_DESCRIPTION_CHARS = 6000


class InterviewPlanRequest(BaseModel):
    track: Track
    kind: Literal["practice", "verification", "job"]
    candidate: Background
    #: Only for the job track, where it is required.
    job: JobBrief | None = None

    @model_validator(mode="after")
    def _job_for_job_track(self) -> "InterviewPlanRequest":
        if (self.track == "job") != (self.job is not None):
            raise ValueError("the job track needs its job, and only it has one")
        return self


class InterviewPlanResponse(BaseModel):
    plan: InterviewPlan
    usage: Usage


def get_interview_plan_agent() -> Agent[None, InterviewPlan]:
    """The planning agent. Tests replace it."""
    return make_agent("interview_plan", InterviewPlan)


def _join(*parts: str | None) -> str:
    return ", ".join(p.strip() for p in parts if p and p.strip())


def job_lines(job: JobBrief | None) -> list[str]:
    """The "Job" section of a prompt (5.7), or nothing."""
    if job is None:
        return []
    lines = ["", "Job:", f"- Title: {job.title.strip()}"]
    if job.company and job.company.strip():
        lines.append(f"- Company: {job.company.strip()}")
    description = " ".join((job.description or "").split())[:JOB_DESCRIPTION_CHARS]
    lines.append(f"- Description: {description or '(none given)'}")
    return lines


def build_prompt(body: InterviewPlanRequest) -> str:
    c = body.candidate
    head = [f"Track: {body.track}", f"Kind: {body.kind} interview", *job_lines(body.job)]
    lines = [*head, "", "Candidate:"]
    start = len(lines)

    def add(label: str, value: str) -> None:
        if value:
            lines.append(f"- {label}: {value}")

    add("Target roles", ", ".join(c.target_roles))
    add("Target countries", ", ".join(c.countries))
    add("Experience level", c.experience_level or "")
    add("Education level", c.education_level or "")
    add("Looking for", ", ".join(c.pathways))
    add("Headline", c.headline or "")
    add("Summary", c.summary or "")
    add("Skills", ", ".join(c.skills))
    for role in c.experience:
        when = " to ".join(p for p in (role.start, role.end) if p)
        head = " at ".join(p for p in (role.title, role.company) if p)
        add("Experience", _join(head, when) + "".join(f"; {h}" for h in role.highlights))
    for study in c.education:
        add("Education", _join(study.degree, study.field, study.institution, study.end))
    for project in c.projects:
        tech = f" ({', '.join(project.technologies)})" if project.technologies else ""
        add(
            "Project",
            (project.name or "Project") + tech + "".join(f"; {h}" for h in project.highlights),
        )
    for item in c.achievements:
        add("Achievement", item)
    add("Certifications", ", ".join(c.certifications))
    for fact in c.facts:
        add("Lynx knows", fact)
    if len(lines) == start:
        lines.append("- (nothing yet: no profile details or CV)")
    return "\n".join(lines)


@router.post("/plan")
async def interview_plan(
    body: InterviewPlanRequest,
    agent: Annotated[Any, Depends(get_interview_plan_agent)],
) -> InterviewPlanResponse:
    plan, usage = await run_task("interview_plan", agent, build_prompt(body))
    return InterviewPlanResponse(plan=tidy(plan), usage=usage)

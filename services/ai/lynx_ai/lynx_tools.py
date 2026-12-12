"""Lynx's tools in the chat (chunk 7.2, ADR 0015).

The model sees these definitions, but never runs them: when it calls one,
POST /v1/lynx/chat ends with a `tool_calls` event, apps/api runs the tool as
the person (so row-level security and the daily caps apply) and calls again
with the results. The argument models here are what the model is told; the
API checks the same rules with zod (packages/shared/src/lynx.ts), and both
sides test against packages/shared/fixtures/lynx-tools.json.
"""

from typing import Literal

from pydantic import BaseModel, Field
from pydantic_ai.tools import ToolDefinition

FactCategory = Literal[
    "summary",
    "experience",
    "education",
    "skill",
    "project",
    "certification",
    "language",
    "achievement",
    "preference",
    "goal",
    "personal",
    "other",
]
CvSection = Literal[
    "summary",
    "experience",
    "education",
    "projects",
    "skills",
    "certifications",
    "languages",
    "achievements",
]


class FindJobs(BaseModel):
    # Required, though it may be null: with an optional query, models searched without the
    # role the person named (KL-79).
    query: str | None = Field(
        max_length=100,
        description="The role or field they asked for, in a few words, e.g. 'ICU nurse' or "
        "'data analyst'. null only when they want anything that fits their profile.",
    )
    country: str | None = Field(
        default=None,
        max_length=60,
        description="A country name, e.g. 'United Arab Emirates' (Dubai is in it).",
    )
    kind: Literal["jobs", "internships", "scholarships"] = "jobs"
    remote_only: bool = False
    limit: int = Field(default=5, ge=1, le=8)


class GetJob(BaseModel):
    job_id: str = Field(max_length=36, description="The opportunity's id (a UUID).")


class ReadCv(BaseModel):
    pass


class SuggestCvEdit(BaseModel):
    section: CvSection
    instruction: str = Field(
        min_length=3,
        max_length=300,
        description="What to change, specific and in English, e.g. 'Shorter, and lead with "
        "the 4 years in ICU nursing'.",
    )


class Remember(BaseModel):
    category: FactCategory
    text: str = Field(
        min_length=1,
        max_length=300,
        description="One short fact in the third person, e.g. 'Prefers day shifts'.",
    )


class CorrectFact(BaseModel):
    fact_id: str = Field(
        max_length=8, description="The fact's id from the list, the 8 characters in brackets."
    )
    text: str = Field(min_length=1, max_length=300, description="The fact as it should read now.")


class PracticeInterview(BaseModel):
    track: Literal["behavioral", "technical", "global_fit", "career_coach"] = Field(
        description="behavioral, technical, global_fit (working abroad) or career_coach."
    )


TOOLS: list[tuple[str, type[BaseModel], str]] = [
    (
        "find_jobs",
        FindJobs,
        "Search the opportunities Lynx ranked for the candidate on Hyperlynx (jobs, "
        "internships or scholarships). Use it when they ask for openings, roles or what "
        "fits them. Returns up to `limit` items with an id, title, company, place and why "
        "each fits; they are shown as a list under your reply.",
    ),
    (
        "get_job",
        GetJob,
        "Read one opportunity in full: description, salary if given, how to apply and why "
        "it fits. Use it for questions about a specific job: one find_jobs returned, or "
        "the job on the page they are on (/app/opportunities/<id>).",
    ),
    (
        "read_cv",
        ReadCv,
        "Read the candidate's CV (the version used for matching, else the latest). Use it "
        "before CV advice and before suggesting a CV edit.",
    ),
    (
        "suggest_cv_edit",
        SuggestCvEdit,
        "Draft an edit to one section of their CV. Nothing changes until they press Apply "
        "on the card shown under your reply; say so. Use it when they ask you to rewrite, "
        "shorten, strengthen or tailor a section.",
    ),
    (
        "remember",
        Remember,
        "Save one fact to 'What Lynx knows about you' when the candidate tells you "
        "something about themselves that matters for their career: a goal, a preference, "
        "a skill, an achievement, a language level, a constraint such as a notice period. "
        "One fact per call. Never save health, religion, ethnicity, sexuality, family "
        "plans, age, ID numbers or passwords. It is saved at once and shown as a card with "
        "Undo.",
    ),
    (
        "correct_fact",
        CorrectFact,
        "Change a fact Lynx already holds when the candidate says it is wrong or out of "
        "date. Shown as a card with Undo.",
    ),
    (
        "practice_interview",
        PracticeInterview,
        "Offer a practice interview with Lynx (voice and video, three a day). Shows a "
        "button that opens the interview setup; it starts nothing by itself.",
    ),
]

ARGS: dict[str, type[BaseModel]] = {name: model for name, model, _ in TOOLS}


def definitions(tools: list[tuple[str, type[BaseModel], str]]) -> list[ToolDefinition]:
    return [
        ToolDefinition(
            name=name, description=description, parameters_json_schema=model.model_json_schema()
        )
        for name, model, description in tools
    ]


def tool_definitions() -> list[ToolDefinition]:
    return definitions(TOOLS)

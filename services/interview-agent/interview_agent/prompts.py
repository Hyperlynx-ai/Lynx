"""Interviewer instructions from the versioned prompt files (policy AI-03)."""

from functools import cache
from pathlib import Path

from .api import InterviewContext
from .config import PROMPTS_DIR

KIND_LABELS = {
    "practice": "practice interview",
    "verification": "verification interview",
    "job": "job interview",
}

TRACK_LABELS = {
    "behavioral": "behavioral",
    "technical": "technical",
    "global_fit": "global fit",
    "career_coach": "career coach",
    "job": "job",
}

#: Longest job title or company name that reaches the prompt (they come from
#: a job posting: data, kept short).
JOB_NAME_CHARS = 120


def _name(value: str | None) -> str | None:
    text = " ".join((value or "").split())[:JOB_NAME_CHARS]
    return text or None


def _track_brief(context: InterviewContext, prompts_dir: Path) -> str:
    brief = _read(prompts_dir / "tracks" / f"{context.track}.md")
    if context.track != "job":
        return brief
    title, company = _name(context.job_title), _name(context.job_company)
    role = f"{title or 'the job'} at {company}" if company else (title or "the job")
    return brief.format(role=role, company=company or "the company")


@cache
def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8").strip()


#: What Lynx is told about the camera, by whether its model can see it.
CAMERA = {
    True: (
        "You can see their camera. Don't comment on their appearance, background "
        "or surroundings, and never accuse them of anything."
    ),
    False: (
        "You can't see their camera in this interview. Never say or suggest that you can see them."
    ),
}


def instructions(
    context: InterviewContext, prompts_dir: Path = PROMPTS_DIR, *, sees_camera: bool = True
) -> str:
    """The interviewer prompt with the interview's details filled in. Only the
    first name reaches the model (no other personal data in the prompt)."""
    if context.track not in TRACK_LABELS:
        raise ValueError(f"unknown track {context.track!r}")
    template = _read(prompts_dir / "interviewer.md")
    return template.format(
        kind_label=KIND_LABELS.get(context.kind, "interview"),
        candidate=context.first_name or "the candidate",
        track_label=TRACK_LABELS[context.track],
        track_brief=_track_brief(context, prompts_dir),
        minutes=context.minutes,
        camera=CAMERA[sees_camera],
    )


#: Said to the model (not the candidate) when time is nearly up.
WRAP_UP = (
    "Time is nearly up. Don't ask another question. Thank the candidate, tell them "
    "their scorecard will be ready shortly, say goodbye, then call finish_interview."
)

#: The model's first turn.
OPENING = (
    "Welcome the candidate as your instructions describe, then ask if they are ready. "
    "Don't ask an interview question yet: call next_question once they are ready."
)

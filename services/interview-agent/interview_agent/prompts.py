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
}


@cache
def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8").strip()


def instructions(context: InterviewContext, prompts_dir: Path = PROMPTS_DIR) -> str:
    """The interviewer prompt with the interview's details filled in. Only the
    first name reaches the model (no other personal data in the prompt)."""
    if context.track not in TRACK_LABELS:
        raise ValueError(f"unknown track {context.track!r}")
    template = _read(prompts_dir / "interviewer.md")
    return template.format(
        kind_label=KIND_LABELS.get(context.kind, "interview"),
        candidate=context.first_name or "the candidate",
        track_label=TRACK_LABELS[context.track],
        track_brief=_read(prompts_dir / "tracks" / f"{context.track}.md"),
        minutes=context.minutes,
    )


#: Said to the model (not the candidate) when time is nearly up.
WRAP_UP = (
    "Time is nearly up. Don't ask another question. Thank the candidate, tell them "
    "their scorecard will be ready shortly, say goodbye, then call finish_interview."
)

#: The model's first turn.
OPENING = "Welcome the candidate as your instructions describe, then ask if they are ready."

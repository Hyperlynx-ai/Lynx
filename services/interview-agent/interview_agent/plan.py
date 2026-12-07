"""The interview's questions and where it stands (chunk 5.3).

Six main questions: an opening question (the same for everyone on a track),
then five planned ones (cv, cv, track, track, motivation) from services/ai's
plan built on the candidate's CV and profile, or from Lynx's own questions
when that plan isn't there. Each planned question has an easier, a standard
and a harder version.

The model judges each answer (strong, adequate or weak) when it asks for the
next question; this code owns the count, the difficulty and the record
(building-livekit-agents: the model interprets, the code owns the state).
"""

import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from functools import cache
from pathlib import Path
from typing import Any, Literal

import yaml

from .config import PROMPTS_DIR

Stage = Literal["cv", "track", "motivation"]
Answer = Literal["strong", "adequate", "weak", "none"]

#: Stages of the five planned questions, in order (packages/shared PLAN_STAGES).
STAGES: tuple[Stage, ...] = ("cv", "cv", "track", "track", "motivation")
#: Main questions: the opening and the five planned ones.
QUESTIONS = 1 + len(STAGES)
#: 1 easier, 2 standard, 3 harder. Everyone starts at standard: the plan's
#: standard version already fits the candidate's level.
EASIER, STANDARD, HARDER = 1, 2, 3
LEVEL_NAMES = {EASIER: "easier", STANDARD: "standard", HARDER: "harder"}


@dataclass(frozen=True)
class PlannedQuestion:
    stage: Stage
    topic: str
    easier: str
    standard: str
    harder: str

    def at(self, level: int) -> str:
        return {EASIER: self.easier, HARDER: self.harder}.get(level, self.standard)


@dataclass(frozen=True)
class Plan:
    field_of_work: str
    level: str
    questions: tuple[PlannedQuestion, ...]
    source: Literal["ai", "fallback"]
    strengths: tuple[str, ...] = ()
    gaps: tuple[str, ...] = ()
    claims: tuple[str, ...] = ()

    def as_report(self) -> dict[str, Any]:
        """The camelCase shape apps/api stores (packages/shared UsedPlan, without `asked`)."""
        return {
            "fieldOfWork": self.field_of_work,
            "level": self.level,
            "strengths": list(self.strengths),
            "gaps": list(self.gaps),
            "claims": list(self.claims),
            "questions": [
                {
                    "stage": q.stage,
                    "topic": q.topic,
                    "easier": q.easier,
                    "standard": q.standard,
                    "harder": q.harder,
                }
                for q in self.questions
            ],
            "source": self.source,
        }


def _question(raw: Mapping[str, Any]) -> PlannedQuestion:
    stage = str(raw["stage"])
    if stage not in ("cv", "track", "motivation"):
        raise ValueError(f"unknown stage {stage!r}")
    texts = {k: str(raw[k]).strip() for k in ("topic", "easier", "standard", "harder")}
    if not all(texts.values()):
        raise ValueError("a planned question has an empty part")
    return PlannedQuestion(stage=stage, **texts)  # type: ignore[arg-type]


def plan_from_api(raw: Mapping[str, Any]) -> Plan:
    """apps/api's plan (camelCase). Raises ValueError if it doesn't fit."""
    questions = tuple(_question(q) for q in raw.get("questions") or [])
    if tuple(q.stage for q in questions) != STAGES:
        raise ValueError("the plan needs five questions: cv, cv, track, track, motivation")
    return Plan(
        field_of_work=str(raw.get("fieldOfWork") or "").strip() or "their field",
        level=str(raw.get("level") or "junior"),
        questions=questions,
        source="ai",
        strengths=tuple(str(s) for s in raw.get("strengths") or []),
        gaps=tuple(str(s) for s in raw.get("gaps") or []),
        claims=tuple(str(s) for s in raw.get("claims") or []),
    )


@cache
def _bank(path: Path) -> dict[str, Any]:
    return yaml.safe_load(path.read_text(encoding="utf-8")) or {}


def opening_question(track: str, prompts_dir: Path = PROMPTS_DIR) -> str:
    return str(_bank(prompts_dir / "questions.yaml")[track]["opening"]).strip()


def fallback_plan(track: str, prompts_dir: Path = PROMPTS_DIR) -> Plan:
    """Lynx's own questions for a track, when the AI plan isn't there."""
    entry = _bank(prompts_dir / "questions.yaml")[track]
    questions = tuple(_question(q) for q in entry["fallback"])
    if tuple(q.stage for q in questions) != STAGES:
        raise ValueError(f"questions.yaml: {track} needs cv, cv, track, track, motivation")
    return Plan(field_of_work="their field", level="junior", questions=questions, source="fallback")


@dataclass(frozen=True)
class NextQuestion:
    n: int
    stage: Stage | Literal["opening"]
    topic: str
    text: str
    level: int


@dataclass
class Progress:
    """Which question comes next, at what difficulty, and what was asked."""

    opening: str
    elapsed: Callable[[], float] = time.monotonic
    asked: list[dict[str, Any]] = field(default_factory=list)
    level: int = STANDARD
    plan: Plan | None = None

    @property
    def n(self) -> int:
        """Main questions asked so far."""
        return len(self.asked)

    @property
    def needs_plan(self) -> bool:
        """True when the next question is a planned one and there's no plan yet."""
        return self.plan is None and 0 < self.n < QUESTIONS

    def next(self, previous: Answer) -> NextQuestion | None:
        """The next main question, or None when all six were asked. `previous`
        is the model's read of the answer to the last question: strong moves
        the next question up a level, weak moves it down."""
        if self.n >= QUESTIONS:
            return None
        if self.n == 0:
            question = NextQuestion(1, "opening", "Tell me about yourself", self.opening, STANDARD)
            previous = "none"
        else:
            if self.plan is None:
                raise RuntimeError("set the plan before the planned questions")
            if previous == "strong":
                self.level = min(HARDER, self.level + 1)
            elif previous == "weak":
                self.level = max(EASIER, self.level - 1)
            planned = self.plan.questions[self.n - 1]
            question = NextQuestion(
                self.n + 1, planned.stage, planned.topic, planned.at(self.level), self.level
            )
        self.asked.append(
            {
                "n": question.n,
                "topic": question.topic[:100],
                "level": question.level,
                "previous": previous,
                "at": round(max(0.0, self.elapsed()), 1),
            }
        )
        return question

    def report(self) -> dict[str, Any] | None:
        """What apps/api keeps (packages/shared UsedPlan), or None before any
        planned question (nothing to keep yet)."""
        if self.plan is None:
            return None
        return {**self.plan.as_report(), "asked": list(self.asked)}


STAGE_HINTS: dict[str, str] = {
    "opening": "the opening question",
    "cv": "about their CV",
    "track": "the core of this track",
    "motivation": "about their motivation",
}


def tool_reply(question: NextQuestion | None, plan: Plan | None) -> str:
    """What next_question tells the model (not the candidate)."""
    if question is None:
        return (
            "That was the last question. Thank the candidate, tell them their scorecard "
            "will be ready shortly, say goodbye, then call finish_interview."
        )
    lines = [
        f"Question {question.n} of {QUESTIONS} ({STAGE_HINTS[question.stage]}, "
        f"{LEVEL_NAMES[question.level]} level).",
        f'Ask it in your own words, in one or two short sentences: "{question.text}"',
    ]
    if plan is not None and question.stage == "cv" and plan.claims:
        lines.append("If it fits, ask how they achieved: " + "; ".join(plan.claims) + ".")
    lines.append(
        "Then listen. Ask at most two short follow-ups if the answer is vague, "
        "then call next_question again."
    )
    return "\n".join(lines)

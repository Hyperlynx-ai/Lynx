"""fact_check: every sentence of a draft against the customer's own lines.

Another call than the one that wrote the draft, which doesn't know who wrote it.
The model names the lines behind each sentence; code then looks whether the
numbers in the sentence are in those very lines, so that a figure of one job
can't move to another.
"""

import re
from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, Field

from ..intake import numbers
from ..tasks import Usage, make_agent, run_task
from .documents import Check
from .facts import Line, numbered

TASK = "fact_check"
_PERCENT = re.compile(r"\d[\d.,]*\s?%")


@dataclass(frozen=True)
class Statement:
    where: str
    text: str
    #: It speaks for the customer, in their CV or on LinkedIn. The others are what
    #: we tell them, and may be plain advice.
    published: bool = True
    #: A task or goal of ours: "4 jobs" and "30 minutes" in it are our suggestion.
    plan: bool = False


class Verdict(BaseModel):
    sentence: int = Field(ge=1, description="The sentence's number")
    verdict: Literal["backed", "advice", "not_backed"]
    lines: list[int] = Field(
        default_factory=list, description="The numbers of the lines that say it"
    )
    note: str | None = Field(
        default=None, description="Always if not backed: what they didn't say, at most 30 words"
    )


class Verdicts(BaseModel):
    verdicts: list[Verdict]


def check_input(statements: list[Statement], lines: list[Line]) -> str:
    listed = "\n".join(
        f"{n}. ({'PROFILE' if s.published else 'NOTE'}, {s.where}) {s.text}"
        for n, s in enumerate(statements, 1)
    )
    return f"<lines>\n{numbered(lines)}\n</lines>\n\n<sentences>\n{listed}\n</sentences>"


def judge(statement: Statement, verdict: Verdict | None, lines: list[Line]) -> Check:
    """The model's verdict, as far as the lines it names bear it out."""
    check = Check(where=statement.where, text=statement.text, verdict="open")
    if verdict is None:
        check.note = "This wasn't checked."
        return check
    if verdict.verdict == "not_backed":
        check.note = verdict.note or "The customer didn't tell us this."
        return check
    named = [lines[n - 1] for n in dict.fromkeys(verdict.lines) if 0 < n <= len(lines)]
    if verdict.verdict == "advice":
        told = set[str]().union(*(numbers(line.text) for line in lines))
        if statement.published:
            check.note = "It says something about the customer without a source."
        elif "%" in statement.text and numbers(statement.text) - told:
            check.note = "It gives a figure without a source."
        else:
            check.verdict = "advice"
        return check
    # A job posting says what an employer wants, not what the customer can do.
    proof = [line for line in named if not (line.posting and statement.published)]
    if not proof:
        check.note = "The customer didn't tell us this."
        return check
    check.evidence = [line.text if not line.posting else line.text[:300] for line in proof]
    known = set[str]().union(*(numbers(line.text) for line in proof))
    figures = " ".join(_PERCENT.findall(statement.text)) if statement.plan else statement.text
    if unknown := sorted(numbers(figures) - known):
        check.note = f"{', '.join(unknown)} isn't in what the customer told us about this."
        return check
    check.verdict = "backed"
    return check


async def fact_check(
    statements: list[Statement], lines: list[Line]
) -> tuple[list[Check], list[Usage]]:
    if not statements:
        return [], []
    agent = make_agent(TASK, Verdicts)
    answer, usage = await run_task(TASK, agent, check_input(statements, lines))
    by_number = {v.sentence: v for v in reversed(answer.verdicts)}
    checks = [judge(s, by_number.get(n), lines) for n, s in enumerate(statements, 1)]
    return checks, [usage]

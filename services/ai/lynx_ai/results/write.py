"""Write, check, write again: what the three documents have in common."""

import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from pydantic import BaseModel

from ..tasks import Usage, make_agent, run_task
from .check import Statement, fact_check
from .documents import Check
from .facts import Customer, Line, numbered, one_line, plain

#: A first draft and two corrections. What is still open then is for the team.
TRIES = 3

#: Words that make a text sound like everybody's, unless the customer used them.
STOCK = re.compile(
    r"\b(?:passionate|results?-(?:driven|oriented)|proven track record|track record|go-getter"
    r"|hard-?working|team player|self-?starter|highly motivated|detail-oriented|dynamic"
    r"|spearhead\w*|leverag\w+|synerg\w+|cutting-edge|seamless\w*|delv\w+|testament|robust"
    r"|fast-paced|thought leader\w*|game-?chang\w+|wealth of experience|honed|adept|utili[sz]\w+"
    r"|ever-evolving|dedicated professional|seasoned)\b",
    re.I,
)
#: "[number]", "X%", "...": a gap left for somebody to fill.
GAP = re.compile(r"\[[^\]]*\]|\bX+\s?%|\bXX+\b|\.\.\.|…|<[^>]+>")
MARKUP = re.compile(r"[*_#`]{1,}\w|^\s*[-•]\s", re.M)
#: Never ours to write about (AI-06, AI-08).
PRIVATE = re.compile(
    r"\b(?:visas?|(?:work|residen\w+|employment) permits?|immigration|nationality|passport"
    r"|marital|married|religio\w+|date of birth)\b",
    re.I,
)
MONEY = re.compile(r"(?:\b(?:AED|USD|INR|EUR|dirhams?|rupees?)\b|[$€£₹])", re.I)


@dataclass
class Built:
    """A draft put together with what code knows better than the model."""

    document: BaseModel
    statements: list[Statement]
    #: What is wrong with it apart from the facts, in words for its next try.
    problems: list[str] = field(default_factory=list)


@dataclass
class Writer[T: BaseModel]:
    """One document for one customer."""

    task: str
    #: What the model returns.
    output: type[T]
    request: str
    lines: list[Line]
    build: Callable[[T], Built]


@dataclass
class Written:
    document: BaseModel
    checks: list[Check]
    usages: list[Usage]
    tries: int
    #: The sentences of the document, as they were checked.
    statements: list[Statement] = field(default_factory=list)

    @property
    def open(self) -> int:
        return sum(check.verdict == "open" for check in self.checks)


def facts_block(lines: list[Line]) -> str:
    return f"<lines>\n{numbered(lines)}\n</lines>"


def clean(text: str | None) -> str:
    """One paragraph, without the long dashes people don't type."""
    return re.sub(r"\s*—\s*|\s+–\s+", ", ", one_line(text))


def paragraphs(text: str | None) -> str:
    return "\n\n".join(p for p in (clean(p) for p in re.split(r"\n+", text or "")) if p)


#: The end of a sentence: not "Example Co. in Pune", "No. 1" or "approx. 40".
_END = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'“])|\n+")
_ABBREVIATION = re.compile(r"\b(?:Co|Ltd|Pvt|Inc|No|approx|Dr|Mr|Ms|Mrs|e\.g|i\.e|St)\.$")


def sentences(text: str | None) -> list[str]:
    found: list[str] = []
    for part in _END.split((text or "").strip()):
        if found and _ABBREVIATION.search(found[-1]):
            found[-1] = f"{found[-1]} {part}"
        elif part.strip():
            found.append(part.strip())
    return found


def style_problems(
    texts: list[str], customer: Customer, lines: list[Line], *, money: bool = True
) -> list[str]:
    """What reads badly, or must not be there, whoever the customer is."""
    whole = "\n".join(texts)
    given = "\n".join(line.text for line in lines if not line.posting).casefold()
    found: list[str] = []
    stock = {m.group() for m in STOCK.finditer(whole) if m.group().casefold() not in given}
    if stock:
        found.append(
            f"It uses stock phrases: {', '.join(sorted(stock))}. Say what they did instead."
        )
    if match := GAP.search(whole):
        found.append(f'It leaves a gap ("{match.group()}"). Write only what is known.')
    if match := MARKUP.search(whole):
        found.append(f'It contains markup ("{match.group().strip()}"). Write plain sentences.')
    if "!" in whole:
        found.append("It has an exclamation mark. Remove it.")
    if match := PRIVATE.search(whole):
        found.append(f'It mentions "{match.group()}". Say nothing about that.')
    if not money and (match := MONEY.search(whole)):
        found.append(f'It talks about amounts of money ("{match.group()}"). Leave them out.')
    own = {plain(job.company) for job in customer.jobs}
    for target in customer.form.targets:
        name = one_line(target.company)
        if (
            len(plain(name)) > 2
            and plain(name) not in own
            and re.search(rf"(?<!\w){re.escape(name)}(?!\w)", whole, re.I)
        ):
            found.append(f"It names {name}, the company of a posting. Write for the role only.")
    return list(dict.fromkeys(found))


def corrections(request: str, draft: BaseModel, built: Built, checks: list[Check]) -> str:
    wrong = [f"- {problem}" for problem in built.problems]
    wrong += [f'- {c.where}: "{c.text}" {c.note or ""}' for c in checks if c.verdict == "open"]
    return (
        f"{request}\n\n<your_last_draft>\n{draft.model_dump_json()}\n</your_last_draft>\n\n"
        "That draft has the problems below. Write the whole document again. Correct these, and"
        " leave the rest as it is. Say less where no line says more: a short true sentence is"
        " better than a full one.\n" + "\n".join(wrong)
    )


async def write(writer: Writer[Any]) -> Written:
    """The best of up to three drafts. What is open in it is marked for the team."""
    agent = make_agent(writer.task, writer.output)
    usages: list[Usage] = []
    best: Written | None = None
    request = writer.request
    for attempt in range(1, TRIES + 1):
        draft, usage = await run_task(writer.task, agent, request)
        usages.append(usage)
        built = writer.build(draft)
        checks, checking = await fact_check(built.statements, writer.lines)
        usages += checking
        noted = [
            Check(where="The whole document", text=problem, verdict="open")
            for problem in built.problems
        ]
        found = Written(built.document, [*noted, *checks], usages, attempt, built.statements)
        if best is None or found.open < best.open:
            best = found
        if not best.open:
            break
        request = corrections(writer.request, draft, built, checks)
    assert best is not None
    return best

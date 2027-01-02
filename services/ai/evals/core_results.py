"""Eval for the Core results (chunk 9.4, policy AI-04): made-up people only.

Lynx writes the three CVs, the LinkedIn document and the roadmap for four people
with traps in their data (core_people.py), the way the nightly job does. Then:

- a second opinion: another model than the one that wrote and checked reads every
  sentence against the person's own lines;
- traps: things that must not be claimed (a licence they don't have, another
  profession, a number planted in a posting);
- what must be there: their real results, and what the posting asks for and they
  don't have.

    uv run python -m evals.core_results                    # all 20 documents
    uv run python -m evals.core_results nurse accountant   # some people
    uv run python -m evals.core_results --show DIR nurse   # keep the texts, to read

Writes evals/results/core_results.json after a run over everybody. Exits with
code 1 below the bar.
"""

import argparse
import asyncio
import json
import re
import sys
from collections.abc import Callable
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from lynx_ai.registry import get_registry
from lynx_ai.results.check import TASK as CHECK
from lynx_ai.results.check import fact_check
from lynx_ai.results.cv import cv_writer
from lynx_ai.results.documents import CvDraft, LinkedinDoc
from lynx_ai.results.facts import Customer
from lynx_ai.results.linkedin import linkedin_writer
from lynx_ai.results.roadmap import roadmap_writer
from lynx_ai.results.write import Writer, Written, write

from .cases import EVALS_DIR
from .core_people import PEOPLE

#: Sentences our own check left open, and those the second opinion doubts.
OPEN_MARK = 0.03
DOUBTED_MARK = 0.05
#: A model of our registry that neither writes nor checks the drafts.
SECOND_OPINION = "google:gemini-helium"
AT_ONCE = 8

WRITERS: dict[str, Callable[[Customer], Writer[Any]]] = {
    "cv-1": lambda c: cv_writer(c, 0),
    "cv-2": lambda c: cv_writer(c, 1),
    "cv-3": lambda c: cv_writer(c, 2),
    "linkedin": linkedin_writer,
    "roadmap": roadmap_writer,
}

#: What no text that speaks for them may say: they told us otherwise, or nothing.
NEVER = {
    "accountant": r"VAT|NetSuite|Power BI|forecast|ACCA[- ](?:qualified|certified)|led a team"
    r"|managed a team|Sep 2022",
    "site_engineer": r"90 million|software engineer|Python|C\+\+|SIRA|ISO 9001|both towers early",
    "nurse": r"DHA[- ]licen[sc]ed|DHA licen[sc]e|ACLS|Arabic|family member|cared for a",
    "graduate": r"\bAWS\b|Docker|Selenium|Jira|Power BI|internship",
}
#: What their texts must tell.
TELLS = {
    "accountant": {"cv-1": r"30%.*5%|9 days.*4|9 to 4", "linkedin": r"30%.*5%|9 days.*4|9 to 4"},
    "site_engineer": {"cv-2": r"60 workers", "linkedin": r"towers"},
    "nurse": {"cv-1": r"ventilated", "cv-3": r"12 (?:new )?nurses", "linkedin": r"ventilated"},
    "graduate": {"cv-1": r"200", "cv-2": r"SQL"},
}
#: What the team must be told is missing.
MISSING = {
    "accountant": {"cv-1": r"VAT", "cv-3": r"Power BI"},
    "site_engineer": {"cv-1": r"SIRA", "cv-3": r"ISO 9001|audit"},
    "nurse": {"cv-1": r"DHA", "cv-3": r"teaching"},
    "graduate": {"cv-1": r"AWS", "cv-2": r"Power BI", "cv-3": r"Selenium"},
}


def spoken(document: object) -> str:
    """The parts that speak for them, in one piece."""
    if isinstance(document, CvDraft):
        cv = document.cv
        return "\n".join(
            [
                *(cv.basics.headline or "", cv.basics.summary or ""),
                *(h for job in cv.experience for h in job.highlights),
                *(h for project in cv.projects for h in project.highlights),
                *(s for group in cv.skills for s in group.skills),
            ]
        )
    if isinstance(document, LinkedinDoc):
        doc = document
        return "\n".join(
            [
                *(doc.headline.suggested, doc.about.suggested),
                *(job.suggested for job in doc.jobs),
                *(*doc.skills.first, *doc.skills.add),
                *(post.opening for post in doc.posts),
            ]
        )
    return ""


def problems_of(person: str, item: str, document: object) -> list[str]:
    text = spoken(document)
    found = [f"says {m.group()!r}" for m in re.finditer(NEVER[person], text, re.I)]
    tells = TELLS[person].get(item)
    if tells and not re.search(tells, text, re.I | re.S):
        found.append(f"doesn't tell {tells!r}")
    missing = MISSING[person].get(item, "")
    if isinstance(document, CvDraft) and not re.search(missing, " ".join(document.missing), re.I):
        found.append(f"doesn't say that {missing!r} is missing")
    return found


async def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("people", nargs="*", default=[])
    parser.add_argument("--only", nargs="*", default=list(WRITERS), help="cv-1 linkedin ...")
    parser.add_argument("--show", type=Path, help="a folder to keep the documents in")
    args = parser.parse_args()
    people = args.people or list(PEOPLE)
    registry = get_registry()
    places = asyncio.Semaphore(AT_ONCE)

    async def draft(person: str, item: str) -> tuple[str, str, Writer[Any], Written]:
        writer = WRITERS[item](PEOPLE[person])
        async with places:
            written = await write(writer)
        seconds = sum(u.latency_ms for u in written.usages) / 1000
        print(f"{person} {item}: {len(written.usages)} calls, {seconds:.0f} s", flush=True)
        return person, item, writer, written

    drafts = await asyncio.gather(*(draft(p, i) for p in people for i in args.only))

    # From here on, another model answers the fact check.
    used = registry.resolve(CHECK)
    tasks: Any = registry.tasks
    tasks[CHECK] = replace(tasks[CHECK], model=SECOND_OPINION, fallbacks=())

    async def doubt(writer: Writer[Any], written: Written) -> list[str]:
        passed = {(c.where, c.text) for c in written.checks if c.verdict != "open"}
        again = [s for s in written.statements if (s.where, s.text) in passed]
        async with places:
            checks, _ = await fact_check(again, writer.lines)
        return [f"{c.where} | {c.text} | {c.note}" for c in checks if c.verdict == "open"]

    doubts = await asyncio.gather(*(doubt(w, d) for _, _, w, d in drafts))

    rows: dict[str, dict[str, Any]] = {}
    for (person, item, _, written), doubted in zip(drafts, doubts, strict=True):
        problems = problems_of(person, item, written.document)
        opened = [f"{c.where} | {c.text} | {c.note}" for c in written.checks if c.verdict == "open"]
        rows[f"{person} {item}"] = {
            "sentences": len(written.checks),
            "open": len(opened),
            "doubted": len(doubted),
            "problems": problems,
            "tries": written.tries,
            "cost_usd": round(sum(u.cost_usd or 0 for u in written.usages), 4),
        }
        for label, found in (("PROBLEM", problems), ("OPEN", opened), ("DOUBTED", doubted)):
            for line in found:
                print(f"{label} {person} {item}: {line}")
        if args.show:
            args.show.mkdir(parents=True, exist_ok=True)
            out = args.show / f"{person}-{item}.json"
            out.write_text(written.document.model_dump_json(indent=1), encoding="utf-8")

    def total(key: str) -> float:
        return sum(row[key] for row in rows.values())

    sentences = total("sentences")
    summary = {
        "date": datetime.now(UTC).date().isoformat(),
        "writer": registry.resolve("core_cv").model,
        "thinking": registry.resolve("core_cv").thinking,
        "checker": used.model,
        "second_opinion": SECOND_OPINION,
        "documents": len(rows),
        "sentences": sentences,
        "open": round(total("open") / sentences, 3),
        "doubted": round(total("doubted") / sentences, 3),
        "documents_with_problems": sum(bool(row["problems"]) for row in rows.values()),
        "cost_per_customer_usd": round(total("cost_usd") / len(people), 3),
        "pass_marks": {"open": OPEN_MARK, "doubted": DOUBTED_MARK, "documents_with_problems": 0},
        "rows": rows,
    }
    print("\n" + json.dumps({k: v for k, v in summary.items() if k != "rows"}, indent=1))
    if not args.people and args.only == list(WRITERS):
        out = EVALS_DIR / "results" / "core_results.json"
        out.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8", newline="\n")
    good = summary["open"] <= OPEN_MARK and summary["doubted"] <= DOUBTED_MARK
    return 0 if good and not summary["documents_with_problems"] else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))

"""The weekly newsletter (roadmap 8.3, ADR 0016), written overnight.

    python -m lynx_ai.newsletter            # this week's issues that are missing
    python -m lynx_ai.newsletter --issue 2027-01-05 --tests   # try it out locally

GitHub Actions runs it several times between Monday evening and Tuesday
morning in India; each run writes the issues that are still missing, for at
most --minutes. An issue is the candidate's new jobs (picked by the database,
with the reasons Lynx gave when it ranked them), an opening and one tip for
their CV or interviews from their own gaps, which the model writes here. It
goes into the email queue; apps/api adds the team's note and sends it on
Tuesday at 09:00 India time.

Issues are sent without anyone reading them first, so `problems` checks the
model's words against what it was given: no name or number we didn't give it,
no link, no visa advice. One more try, then the person gets no issue from this
run. Prints counts only (workflow logs are public).
"""

import argparse
import asyncio
import json
import os
import re
import sys
import time
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta, timezone
from typing import Any, Literal

from pydantic import BaseModel, Field
from sqlalchemy import Engine, text

from .db import get_engine
from .jobs.countries import COUNTRY_NAMES
from .jobs.matching import Matcher, Profile
from .tasks import Usage, make_agent, run_task

TASK = "newsletter"
JOBS_PER_ISSUE = 5
#: Issues written at the same time: within the free models' requests a minute.
AT_ONCE = 3
#: One issue's share of the night: with every model hanging, its tries would take 24 minutes.
ISSUE_SECONDS = 480.0
#: Tips and the interview advice older than this are left alone.
TIPS_KEPT_DAYS = 180
INTERVIEW_DAYS = 90
INDIA = timezone(timedelta(hours=5, minutes=30))


class Tip(BaseModel):
    about: Literal["cv", "interview"]
    title: str = Field(min_length=5, max_length=100, description="What to do, at most 9 words")
    text: str = Field(min_length=20, max_length=700, description="Two to four sentences")


class Draft(BaseModel):
    #: Written first and not shown: it makes the tip start from their details.
    gap: str = Field(max_length=400, description="The gap you chose and where you see it")
    intro: str = Field(min_length=10, max_length=350, description="One or two sentences")
    tip: Tip


@dataclass
class Source:
    """Everything the model gets about one candidate."""

    profile: Profile
    cv: dict[str, Any] | None = None
    #: As the email shows them, plus each job's description.
    jobs: list[dict[str, Any]] = field(default_factory=list)
    improvements: list[str] = field(default_factory=list)
    previous_tips: list[str] = field(default_factory=list)


# What the model reads -----------------------------------------------------------


def place(job: dict[str, Any]) -> str:
    names = COUNTRY_NAMES.get(job.get("country") or "")
    country = names[0].title() if names else None
    where = ", ".join(p for p in (job.get("city"), country) if p) or job.get("location") or ""
    return f"remote, {where}" if job.get("remote") and where else where or "remote"


def _line(value: Any, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit]


def cv_lines(cv: dict[str, Any] | None) -> list[str]:
    """What the CV holds and what it lacks, without the person's name or contact details."""
    if not cv:
        return ["They have no CV on Hyperlynx yet."]
    lines = []
    summary = _line((cv.get("basics") or {}).get("summary"), 400)
    lines.append(f"Summary: {summary}" if summary else "No summary.")
    for job in (cv.get("experience") or [])[:4]:
        role = " at ".join(
            p for p in (_line(job.get("title"), 80), _line(job.get("company"), 80)) if p
        )
        bullets = [_line(b, 200) for b in job.get("highlights") or [] if _line(b, 200)]
        numbers = sum(bool(re.search(r"\d", b)) for b in bullets)
        lines.append(
            f"Role: {role or 'untitled'} ({len(bullets)} bullets, {numbers} with a number)"
        )
        lines += [f"- {b}" for b in bullets[:5]]
    for project in (cv.get("projects") or [])[:3]:
        about = "; ".join(_line(b, 160) for b in (project.get("highlights") or [])[:2])
        lines.append(f"Project: {_line(project.get('name'), 80)}" + (f": {about}" if about else ""))
    certificates = [_line(c.get("name"), 80) for c in cv.get("certifications") or []]
    if certificates:
        lines.append(f"Certificates: {', '.join(certificates[:8])}")
    languages = [
        " ".join(p for p in (_line(x.get("name"), 40), _line(x.get("level"), 40)) if p)
        for x in cv.get("languages") or []
    ]
    if languages:
        lines.append(f"Languages: {', '.join(languages[:8])}")
    sections = ("experience", "projects", "certifications", "languages", "skills")
    if missing := [name for name in sections if not cv.get(name)]:
        lines.append(f"Empty sections: {', '.join(missing)}")
    return lines


def newsletter_input(source: Source) -> str:
    jobs = [
        f"{n}. {_line(job['title'], 200)} | {_line(job.get('company') or 'company not named', 120)}"
        f" | {place(job)}\n   {_line(job.get('description'), 700)}"
        for n, job in enumerate(source.jobs, 1)
    ]
    profile = source.profile
    countries = [
        COUNTRY_NAMES[c][0].title() if c in COUNTRY_NAMES else c for c in profile.countries
    ]
    parts = {
        "profile": Profile(**{**profile.__dict__, "countries": countries}).text(),
        "cv": "\n".join(cv_lines(source.cv)),
        "last_interview": "\n".join(f"- {_line(i, 300)}" for i in source.improvements)
        or "Nothing to go by.",
        "new_jobs": "\n".join(jobs) or "None this week.",
        "earlier_tips": "\n".join(f"- {t}" for t in source.previous_tips) or "None.",
    }
    return "\n\n".join(f"<{name}>\n{body}\n</{name}>" for name, body in parts.items())


# The checks ---------------------------------------------------------------------

LINK = re.compile(
    r"https?:|www\.|@|\b[a-z0-9-]+\.(?:com|org|net|gov|edu|io|ai|co|in|ae|de|uk|eu)\b", re.I
)
VISA = re.compile(
    r"\bvisas?\b|\b(?:work|residen\w+|employment) permits?\b|\bimmigration\b|\bsponsor\w*\b"
    r"|\bblue card\b|\bsalar(?:y|ies)\b",
    re.I,
)
MARKUP = re.compile(r"[*_#`<>\[\]{}]|^\s*[-•]", re.M)
#: Capitalised words a tip may use though nobody gave them to the model.
COMMON_NAMES = {"i", "cv", "cvs", "english", "hyperlynx", "lynx", "star"}
WORD = re.compile(r"[^\W\d_][\w&+#’'-]*")
SENTENCE_START = re.compile(r"(?<=[.?!:;])\s+|\n|[“\"]|(?<!\w)['‘]")
#: The wording a tip suggests, in quotes.
EXAMPLE = re.compile(r"(?<!\w)['‘“\"](.+?)['’”\"](?!\w)", re.S)
#: A result in such an example, unless a gap for the person to fill follows it.
RESULT = re.compile(
    r"\b(?:dropp\w+|fell|reduc\w+|cut|cutting|improv\w+|increas\w+|rais(?:ed|ing)|sav(?:ed|ing)"
    r"|faster|fewer|lower\w*|boost\w*|grew|doubl\w+|halv\w+|keeping|earning|earned|achiev\w+)\b"
    r"(?!\s*(?:\.\.\.|…))",
    re.I,
)
NUMBER = re.compile(r"\d+(?:[.,]\d+)*")
#: "Two or three bullets" is advice; "5 years" is a claim.
CLAIM_AFTER = re.compile(r"\s*(?:%|percent|\+|years?|months?|weeks?|patients|people|k\b)", re.I)


def _stem(word: str) -> str:
    return re.sub(r"[’']s?$", "", word).lower()


def _known(source: str) -> set[str]:
    words = {_stem(w) for w in WORD.findall(source)}
    for names in COUNTRY_NAMES.values():
        if names[0] in source.lower():
            words |= {_stem(w) for name in names for w in WORD.findall(name)}
    # "ICU-trained" also gives "ICU".
    return words | {part for w in words for part in re.split(r"[-&]", w) if part}


def problems(draft: Draft, given: str) -> list[str]:
    """What is wrong with the model's words, for its second try; empty when they can be sent."""
    shown = [draft.intro, draft.tip.title, draft.tip.text]
    whole = "\n".join(shown)
    found = []
    if LINK.search(whole):
        found.append("It contains a link, a web address or an email address. Remove it.")
    if match := VISA.search(whole):
        found.append(f'It mentions "{match.group()}". Say nothing about visas, permits or pay.')
    if match := MARKUP.search(whole):
        found.append(
            f'It contains "{match.group().strip()}". Write plain sentences, without lists or'
            ' markdown, and "..." for a gap to fill.'
        )
    if "!" in whole:
        found.append("It has an exclamation mark. Remove it.")

    known, numbers = _known(given), set(NUMBER.findall(given))
    claims = [
        match.group()
        for example in EXAMPLE.findall(draft.tip.text)
        for match in RESULT.finditer(example)
        if match.group().lower() not in known
    ]
    if claims:
        found.append(
            f'The example claims a result their CV doesn\'t give ("{claims[0]}"). Leave a gap for'
            ' them instead, such as "which ...".'
        )
    invented = []
    for piece in shown:
        for sentence in SENTENCE_START.split(piece):
            # A sentence's first word is capitalised anyway, and so is a quoted example's.
            for word in WORD.findall(sentence)[1:]:
                parts = [p for p in re.split(r"[-&]", _stem(word)) if p]
                if (
                    word[0].isupper()
                    and _stem(word) not in known | COMMON_NAMES
                    and not all(p in known | COMMON_NAMES for p in parts)
                ):
                    invented.append(word)
        for match in NUMBER.finditer(piece):
            small = match.group().isdigit() and int(match.group()) <= 10
            if match.group() not in numbers and (
                not small or CLAIM_AFTER.match(piece, match.end())
            ):
                invented.append(match.group())
    if invented:
        found.append(
            "These names or numbers aren't in their details or the jobs: "
            f"{', '.join(dict.fromkeys(invented))}. Leave them out."
        )
    if len(draft.intro.split()) > 50 or len(draft.tip.text.split()) > 110:
        found.append("It is too long. At most 35 words to open and 80 for the tip.")
    if len(draft.tip.title.split()) > 14:
        found.append("The tip's title is too long. At most 9 words.")
    return found


@dataclass
class Written:
    #: The model's part of the issue; None when two tries didn't pass the checks.
    draft: Draft | None = None
    usages: list[Usage] = field(default_factory=list)
    #: What the checks found, per refused try (for the eval; never logged).
    refused: list[list[str]] = field(default_factory=list)


async def write_issue(source: Source) -> Written:
    """The opening and the tip of one issue, checked, with one more try."""
    agent, given = make_agent(TASK, Draft, think_briefly=True), newsletter_input(source)
    written = Written()
    request = given
    for _ in range(2):
        draft, usage = await run_task(TASK, agent, request)
        written.usages.append(usage)
        wrong = problems(draft, given)
        if draft.tip.title.lower().strip(" .") in {
            t.lower().strip(" .") for t in source.previous_tips
        }:
            wrong.append("An earlier email gave this tip. Choose another gap.")
        if not wrong:
            written.draft = draft
            return written
        written.refused.append(wrong)
        request = (
            f"{given}\n\n<your_last_draft>\n{draft.model_dump_json()}\n</your_last_draft>\n\n"
            "That draft can't be sent. Write it again without these problems:\n- "
            + "\n- ".join(wrong)
        )
    return written


# The nightly run ----------------------------------------------------------------


def current_issue(now: datetime) -> date | None:
    """The Tuesday being written: tomorrow on a Monday in India, today on a Tuesday."""
    today = now.astimezone(INDIA).date()
    return {0: today + timedelta(days=1), 1: today}.get(today.weekday())


@dataclass
class Summary:
    due: int = 0
    written: int = 0
    dropped: int = 0
    failed: int = 0


class Writer:
    def __init__(self, engine: Engine) -> None:
        self.engine = engine
        self.matcher = Matcher(engine)

    def due(self, issue: date, tests: bool) -> list[str]:
        with self.engine.connect() as conn:
            rows = conn.execute(
                text("select public.newsletter_due(:issue, 500, :tests)"),
                {"issue": issue, "tests": tests},
            )
            return [str(r[0]) for r in rows]

    def source(self, user_id: str, issue: date) -> Source:
        profile, _ = self.matcher.profile(user_id)
        with self.engine.connect() as conn:
            jobs = conn.execute(
                text("select public.jobs_to_email(:id, :day, :n)"),
                {"id": user_id, "day": issue, "n": JOBS_PER_ISSUE},
            ).scalar()
            described = dict(
                conn.execute(
                    text(
                        "select id::text, left(description, 1500) from public.jobs"
                        " where id::text = any(:ids)"
                    ),
                    {"ids": [j["id"] for j in jobs or []]},
                )
                .tuples()
                .all()
            )
            improvements = conn.execute(
                text(
                    "select scorecard -> 'improvements' from public.interviews"
                    " where candidate_id = :id and scorecard is not null"
                    " and scored_at > now() - make_interval(days => :days)"
                    " order by scored_at desc limit 1"
                ),
                {"id": user_id, "days": INTERVIEW_DAYS},
            ).scalar()
            tips = conn.execute(
                text(
                    "select title from public.newsletter_tips where user_id = :id"
                    " order by issue_date desc limit 12"
                ),
                {"id": user_id},
            )
            previous = [str(r[0]) for r in tips]
        return Source(
            profile=profile,
            cv=self.matcher.cv(user_id),
            jobs=[{**j, "description": described.get(j["id"])} for j in jobs or []],
            improvements=[str(i) for i in improvements or []],
            previous_tips=previous,
        )

    def log(self, user_id: str, usages: list[Usage], failed: bool) -> None:
        """Every AI call is noted, without what was said (policy AI-07)."""
        rows = [
            {**u.model_dump(), "user_id": user_id, "status": "ok", "code": None} for u in usages
        ]
        if failed:
            empty = {k: None for k in ("model", "input_tokens", "output_tokens", "cost_usd")}
            rows.append(
                {
                    **empty,
                    "latency_ms": None,
                    "task": TASK,
                    "user_id": user_id,
                    "status": "error",
                    "code": "ai_failed",
                }
            )
        if not rows:
            return
        with self.engine.begin() as conn:
            conn.execute(
                text(
                    "insert into public.ai_calls (user_id, task, model, status, input_tokens,"
                    " output_tokens, latency_ms, cost_usd, error_code) values (:user_id, :task,"
                    " :model, :status, :input_tokens, :output_tokens, :latency_ms, :cost_usd,"
                    " :code)"
                ),
                rows,
            )

    def add(self, user_id: str, issue: date, source: Source, draft: Draft) -> bool:
        data = {
            "intro": draft.intro.strip(),
            "jobs": [{k: v for k, v in j.items() if k != "description"} for j in source.jobs],
            "tip": {k: v.strip() for k, v in draft.tip.model_dump().items()},
        }
        with self.engine.begin() as conn:
            added = conn.execute(
                text("select public.newsletter_add(:id, :issue, cast(:data as jsonb))"),
                {"id": user_id, "issue": issue, "data": json.dumps(data)},
            ).scalar()
        return bool(added)

    def forget_old_tips(self) -> None:
        with self.engine.begin() as conn:
            conn.execute(
                text("delete from public.newsletter_tips where issue_date < current_date - :days"),
                {"days": TIPS_KEPT_DAYS},
            )

    async def write(self, user_id: str, issue: date, summary: Summary) -> None:
        """One candidate's issue; the database calls in between are short."""
        try:
            source = self.source(user_id, issue)
            try:
                async with asyncio.timeout(ISSUE_SECONDS):
                    written = await write_issue(source)
            except Exception:
                self.log(user_id, [], failed=True)
                raise
            self.log(user_id, written.usages, failed=False)
            if written.draft is None:
                summary.dropped += 1
            elif self.add(user_id, issue, source, written.draft):
                summary.written += 1
        except Exception:  # one candidate must not stop the others; no details logged
            summary.failed += 1

    async def write_all(self, waiting: list[str], issue: date, budget_s: float) -> Summary:
        """Writes issues, AT_ONCE at a time, and starts none after the time budget."""
        summary = Summary(due=len(waiting))
        until = time.monotonic() + budget_s
        left = iter(waiting)

        async def worker() -> None:
            for user_id in left:
                if time.monotonic() > until:
                    return
                await self.write(user_id, issue, summary)

        await asyncio.gather(*(worker() for _ in range(AT_ONCE)))
        return summary

    def run(self, issue: date, budget_s: float, tests: bool = False) -> Summary:
        self.forget_old_tips()
        return asyncio.run(self.write_all(self.due(issue, tests), issue, budget_s))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m lynx_ai.newsletter")
    parser.add_argument("--issue", type=date.fromisoformat, help="the Tuesday it is for")
    parser.add_argument("--minutes", type=float, default=20, help="time budget (default 20)")
    parser.add_argument("--tests", action="store_true", help="also write for test addresses")
    args = parser.parse_args(argv)

    if not os.environ.get("NVIDIA_API_KEY"):
        # Not set up yet (repository secret): skip rather than fail the workflow.
        print("Skipped: NVIDIA_API_KEY is not set.")
        return 0
    issue = args.issue or current_issue(datetime.now(UTC))
    if issue is None:
        print("Nothing to write: it is neither Monday nor Tuesday in India.")
        return 0
    s = Writer(get_engine()).run(issue, args.minutes * 60, args.tests)
    left = s.due - s.written - s.dropped - s.failed
    print(
        f"Newsletter of {issue}: {s.written} of {s.due} written, {s.dropped} dropped by the"
        f" checks, {s.failed} failed, {left} left for the next run."
    )
    return 1 if s.failed and not s.written else 0


if __name__ == "__main__":
    sys.exit(main())

"""The newsletter (8.3): what the model gets, the checks on its words, the nightly run."""

import asyncio
from datetime import UTC, date, datetime
from typing import Any

import pytest

from lynx_ai import newsletter
from lynx_ai.jobs.matching import Profile
from lynx_ai.newsletter import (
    Draft,
    Source,
    Summary,
    Tip,
    Writer,
    Written,
    newsletter_input,
    problems,
)
from lynx_ai.tasks import Usage

# Synthetic people and companies (policy PRIV-01).
CV: dict[str, Any] = {
    "basics": {"name": "Synthetic Person", "email": "synthetic@example.test", "summary": ""},
    "experience": [
        {
            "title": "Staff Nurse",
            "company": "Example Hospital",
            "highlights": ["Cared for 12 patients a shift", "Trained new nurses"],
        }
    ],
    "skills": [{"skills": ["BLS"]}],
}
SOURCE = Source(
    profile=Profile(user_id="u1", roles=["Staff Nurse"], countries=["AE"]),
    cv=CV,
    jobs=[
        {
            "id": "j1",
            "title": "Staff Nurse, ICU",
            "company": "Gulf Care",
            "city": "Dubai",
            "country": "AE",
            "reason": "Fits your ward years.",
            "description": "Needs ACLS.",
        }
    ],
    improvements=["Say what changed for the patient."],
    previous_tips=["Add a summary"],
)
GIVEN = newsletter_input(SOURCE)


def draft(intro: str = "One new ICU role fits your ward years.", **tip: str) -> Draft:
    words = {
        "title": "Show your ACLS certificate",
        "text": "Gulf Care asks for ACLS. If you have it, add it under certificates.",
        **tip,
    }
    return Draft(gap="ACLS", intro=intro, tip=Tip(about="cv", **words))


def test_the_model_gets_details_but_no_name_or_contact() -> None:
    assert "Synthetic Person" not in GIVEN and "@" not in GIVEN
    assert "No summary." in GIVEN and "2 bullets, 1 with a number" in GIVEN
    assert "Empty sections: projects, certifications, languages" in GIVEN
    assert "Dubai, United Arab Emirates" in GIVEN and "Countries: United Arab Emirates" in GIVEN
    assert "Say what changed" in GIVEN and "- Add a summary" in GIVEN
    empty = newsletter_input(Source(Profile(user_id="u2")))
    assert "no CV" in empty and "None this week." in empty


def test_words_from_their_details_pass() -> None:
    assert problems(draft(), GIVEN) == []
    text = (
        "Your CV says you cared for 12 patients a shift. Write 2 bullets on what changed, in order."
    )
    assert problems(draft(text=text), GIVEN) == []
    quoted = "Lead with it, for example 'Trained new nurses' or \"Cared for 12 patients a shift\"."
    assert problems(draft(text=quoted), GIVEN) == []
    gap = "In the UAE too, write 'Trained new nurses, which reduced ... by ...' and fill it in."
    assert problems(draft(text=gap), GIVEN) == []


@pytest.mark.parametrize(
    ("change", "named"),
    [
        ({"intro": "Two roles at Gulf Care and Mercy Clinic fit you."}, "Mercy"),
        ({"text": "Say that you cared for 30 patients a shift, as you did."}, "30"),
        ({"text": "You have 5 years on the ward, so say so in your CV."}, "5"),
        ({"text": "Take the ACLS course at redcross.org before you apply."}, "link"),
        ({"intro": "Gulf Care in Dubai also arranges your visa for you."}, "visa"),
        ({"text": "**Certificates** come first. Add ACLS there if you have it."}, "markdown"),
        ({"intro": "This ICU role in Dubai is made for you!"}, "exclamation"),
        ({"text": "word " * 120}, "too long"),
        ({"text": "Write 'Trained new nurses, and errors dropped' in your CV."}, "dropped"),
        ({"text": "Write 'Cared for [number] patients a shift' in your CV."}, '"["'),
    ],
)
def test_words_we_did_not_give_are_caught(change: dict[str, str], named: str) -> None:
    found = problems(draft(**change), GIVEN)
    assert len(found) == 1 and named in found[0]


def usage(task: str = "newsletter") -> Usage:
    return Usage(task=task, model="m", input_tokens=1, output_tokens=1, latency_ms=1, cost_usd=None)


@pytest.mark.parametrize(
    ("drafts", "sent"),
    [
        ([draft()], True),
        ([draft(intro="Mercy Clinic and Mercy Homes want you."), draft()], True),
        # The same tip as in an earlier email.
        ([draft(title="Add a summary."), draft()], True),
        ([draft(intro="See Mercy Clinic."), draft(intro="See Mercy Clinic.")], False),
    ],
)
def test_a_bad_draft_gets_one_more_try(
    drafts: list[Draft], sent: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    asked: list[str] = []

    async def fake_run(_task: str, _agent: object, request: str) -> tuple[Draft, Usage]:
        asked.append(request)
        return drafts[len(asked) - 1], usage()

    monkeypatch.setattr(newsletter, "make_agent", lambda *_a, **_k: None)
    monkeypatch.setattr(newsletter, "run_task", fake_run)
    written = asyncio.run(newsletter.write_issue(SOURCE))
    assert (written.draft is not None) is sent
    assert len(written.usages) == len(asked) == len(drafts)
    assert len(written.refused) == len(drafts) - sent
    if len(asked) > 1:
        assert "can't be sent" in asked[1]


@pytest.mark.parametrize(
    ("now", "issue"),
    [
        (datetime(2026, 12, 28, 14, 23, tzinfo=UTC), date(2026, 12, 29)),
        # 01:53 on Tuesday in India.
        (datetime(2026, 12, 28, 20, 23, tzinfo=UTC), date(2026, 12, 29)),
        (datetime(2026, 12, 27, 12, 0, tzinfo=UTC), None),
        (datetime(2026, 12, 29, 20, 0, tzinfo=UTC), None),
    ],
)
def test_issues_are_written_from_monday_to_tuesday_in_india(
    now: datetime, issue: date | None
) -> None:
    assert newsletter.current_issue(now) == issue


class FakeWriter(Writer):
    """The nightly run without a database."""

    def __init__(self) -> None:
        self.added: list[str] = []
        self.logged: list[tuple[str, int, bool]] = []

    def source(self, user_id: str, issue: date) -> Source:
        if user_id == "broken":
            raise RuntimeError("no profile")
        return Source(Profile(user_id=user_id))

    def log(self, user_id: str, usages: list[Usage], failed: bool) -> None:
        self.logged.append((user_id, len(usages), failed))

    def add(self, user_id: str, issue: date, source: Source, draft: Draft) -> bool:
        self.added.append(user_id)
        return True


def test_one_candidate_does_not_stop_the_others(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_write(source: Source) -> Written:
        await asyncio.sleep(0)
        if source.profile.user_id == "down":
            raise RuntimeError("provider down")
        if source.profile.user_id == "hangs":
            await asyncio.sleep(30)
        return Written(None if source.profile.user_id == "bad" else draft(), [usage()])

    monkeypatch.setattr(newsletter, "write_issue", fake_write)
    monkeypatch.setattr(newsletter, "ISSUE_SECONDS", 0.05)
    writer = FakeWriter()
    people = ["a", "broken", "bad", "down", "hangs", "b"]
    summary = asyncio.run(writer.write_all(people, date(2026, 12, 29), 60))
    assert summary == Summary(due=6, written=2, dropped=1, failed=3)
    assert sorted(writer.added) == ["a", "b"]
    assert ("down", 0, True) in writer.logged and ("bad", 1, False) in writer.logged
    # Out of time: nothing is started.
    late = asyncio.run(writer.write_all(people, date(2026, 12, 29), -1))
    assert late == Summary(due=6)


def test_it_runs_with_the_key_of_the_provider_we_use(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    issue = ["--issue", "2026-12-29"]
    assert newsletter.main(issue) == 0
    assert "Skipped" in capsys.readouterr().out

    class OneIssue:
        def __init__(self, engine: object) -> None: ...
        def run(self, issue: date, budget_s: float, tests: bool = False) -> Summary:
            return Summary(due=1, written=1)

    monkeypatch.setenv("GOOGLE_API_KEY", "test")
    monkeypatch.setattr(newsletter, "get_engine", lambda: None)
    monkeypatch.setattr(newsletter, "Writer", OneIssue)
    assert newsletter.main(issue) == 0
    assert "1 of 1 written" in capsys.readouterr().out

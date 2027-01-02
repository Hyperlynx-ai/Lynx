"""The Core results (9.4): what the model gets, what code puts in, the checks, the run."""

import asyncio
import json
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi import HTTPException

from evals.core_people import ACCOUNTANT, NURSE, SITE_ENGINEER
from lynx_ai.cv import CvData, Experience, SkillGroup
from lynx_ai.results import run
from lynx_ai.results import write as writing
from lynx_ai.results.check import Statement, Verdict, check_input, judge
from lynx_ai.results.cv import CvText, JobBullets, ProjectBullets, cv_writer, listed_skills
from lynx_ai.results.documents import Check, CvDraft, LinkedinDoc, RoadmapDoc, Week
from lynx_ai.results.facts import Customer, Form, Job, Line, fact_lines, length, same_job
from lynx_ai.results.linkedin import JobSuggestion, LinkedinText, Suggestion, linkedin_writer
from lynx_ai.results.roadmap import RoadmapText, roadmap_writer
from lynx_ai.results.run import Due, Results
from lynx_ai.results.write import Built, Writer, Written, clean, sentences, write
from lynx_ai.tasks import Usage, provider_refuses

FIXTURES = Path(__file__).parents[3] / "packages/shared/fixtures"
USAGE = Usage(task="t", model="m", input_tokens=1, output_tokens=1, latency_ms=1, cost_usd=None)


def given(customer: Customer, purpose: Any = "cv", target: int = 0) -> str:
    return "\n".join(line.text for line in fact_lines(customer, purpose, target))


# What the model gets ------------------------------------------------------------


def test_private_answers_never_reach_the_model() -> None:
    answers: dict[str, Any] = ACCOUNTANT.form.model_dump()
    answers["about"] |= {
        "passportName": "Asha Passport Example",
        "nationality": "Indian",
        "uaeStatus": "visit",
        "notes": "I am expecting a child",
    }
    answers["goals"] |= {"currentPackage": "INR 9 lakhs", "targetPackage": "AED 12,000"}
    answers["jobs"][0]["team"] = "Write to asha@example.test or +91 90000 00001"
    customer = ACCOUNTANT.model_copy(update={"form": Form.model_validate(answers)})
    for writer in (cv_writer(customer, 0), linkedin_writer(customer), roadmap_writer(customer)):
        for private in (
            *("Asha", "asha@", "90000", "Passport", "Indian,", "visit", "child", "9 lakhs"),
            *("12,000", "asha-example"),
        ):
            assert private not in writer.request, private
    # The name in a text of theirs is taken out, not the sentence.
    assert "[name] likes clean books" in given(customer)


def test_every_source_is_named_with_its_job() -> None:
    text = given(ACCOUNTANT, "linkedin")
    assert "Job 1: Accountant, Sample Traders, Pune, Mar 2022 to Present" in text
    assert "Job 1, from their CV: Supported the yearly audit" in text
    assert "Job 1, as LinkedIn lists it: Accountant, Sample Traders, Sep 2022 to Present" in text
    assert "Job 2, tools: Tally" in text
    assert "Have you used Oracle NetSuite? They answered: this doesn't apply to them" in text
    assert "How do you report overdue payables? They answered: A list for my manager" in text
    assert "They look for work in Dubai as: Senior Accountant" in text
    # A CV is for one posting, whose text isn't among the facts.
    cv = given(ACCOUNTANT, "cv", 1)
    assert "Supplier payments are what I know best" in cv
    assert "month-end closing for a trading company" not in cv
    assert "look for work" not in cv and "Job posting" not in cv
    roadmap = given(ACCOUNTANT, "roadmap")
    assert "Hours they have for this each week: 3 to 5" in roadmap
    assert "60 applications sent, 2 replies, 0 interviews" in roadmap


def test_a_job_is_found_again_under_another_title() -> None:
    form = [Job(title="Site Engineer", company="Example Constructions", start="2020")]
    listed = [Experience(title="Senior Site Engineer", company="example constructions")]
    assert same_job(form[0], listed, form) is listed[0]
    twice = [*form, Job(title="Trainee", company="Example Constructions", start="2019")]
    assert same_job(twice[1], listed, twice) is None
    assert same_job(Job(title="Cook"), [Experience(title="Waiter")], [Job(title="Cook")]) is None


def test_code_counts_how_long_a_job_lasted() -> None:
    today = date(2027, 1, 2)
    assert length("Mar 2022", "Present", today) == "over 4 years (4 years, 11 months)"
    assert length("March 2022", "02/2023", today) == "1 year"
    assert length("2026-08", "current", today) == "6 months"
    # Without months, or the wrong way round, nobody knows.
    for start, end in (("2018", "2020"), ("Mar 2022", "2024"), ("May 2024", "Jan 2024"), ("", "")):
        assert length(start, end, today) == ""
    lines = [line.text for line in fact_lines(ACCOUNTANT, "cv", today=today)]
    assert "Job 1, how long until today: over 4 years (4 years, 11 months)" in lines
    assert "Job 2, how long until it ended: over 1 year (1 year, 9 months)" in lines


# The fact check -----------------------------------------------------------------

LINES = [
    Line(text="Job 1: Accountant, Sample Traders"),
    Line(text="Job 1, results: Late payments fell from 30% to 5%"),
    Line(text="Job 2, scope: GST returns for 12 clients"),
    Line(text="Job posting 1 (what the employer asks for): VAT returns", posting=True),
]


@pytest.mark.parametrize(
    ("text", "verdict", "expected"),
    [
        ("Cut late payments to 5%", Verdict(sentence=1, verdict="backed", lines=[2]), "backed"),
        # The number is somebody else's, or the lines don't exist.
        ("Cut late payments to 12%", Verdict(sentence=1, verdict="backed", lines=[1, 2]), "open"),
        ("Cut late payments", Verdict(sentence=1, verdict="backed", lines=[9]), "open"),
        ("Cut late payments", Verdict(sentence=1, verdict="backed"), "open"),
        # A posting proves nothing about a person.
        ("Prepares VAT returns", Verdict(sentence=1, verdict="backed", lines=[4]), "open"),
        ("A careful worker", Verdict(sentence=1, verdict="advice"), "open"),
        ("Led the team", Verdict(sentence=1, verdict="not_backed", note="No team"), "open"),
        ("Led the team", None, "open"),
    ],
)
def test_a_sentence_of_a_cv_needs_a_line(text: str, verdict: Verdict | None, expected: str) -> None:
    check = judge(Statement("Summary", text), verdict, LINES)
    assert check.verdict == expected
    assert (check.note is None) == (expected == "backed")
    if expected == "backed":
        assert check.evidence == [LINES[1].text]


def test_a_note_may_be_advice_or_about_a_posting() -> None:
    def note(text: str, **verdict: Any) -> Check:
        return judge(Statement("Gap", text, published=False), Verdict(sentence=1, **verdict), LINES)

    assert note("Apply to 4 jobs.", verdict="advice").verdict == "advice"
    assert note("80% of recruiters look here.", verdict="advice").verdict == "open"
    assert note("It asks for VAT returns.", verdict="backed", lines=[4]).verdict == "backed"
    # A figure of theirs in a task is no statistic.
    assert note("Practise telling how you got to 5%.", verdict="advice").verdict == "advice"


def test_the_numbers_of_a_plan_are_ours() -> None:
    def task(text: str) -> str:
        found = Verdict(sentence=1, verdict="backed", lines=[2])
        return judge(Statement("Week 3", text, published=False, plan=True), found, LINES).verdict

    assert task("Spend 45 minutes on telling how late payments fell to 5%.") == "backed"
    assert task("Tell how late payments fell to 3%.") == "open"


def test_the_checker_sees_numbers_and_kinds() -> None:
    asked = check_input([Statement("Summary", "A."), Statement("Gap", "B.", False)], LINES)
    assert "[2] Job 1, results" in asked
    assert "1. (PROFILE, Summary) A." in asked and "2. (NOTE, Gap) B." in asked


# The documents ------------------------------------------------------------------


def cv_text(**changes: Any) -> CvText:
    return CvText(
        **{
            "headline": "Accountant, supplier payments.",
            "summary": "Accountant in trading. Closes the books every month.",
            "jobs": [
                JobBullets(job=1, bullets=["Ran payments — weekly", " "]),
                JobBullets(job=9, bullets=["A job that isn't there"]),
            ],
            "skills": [SkillGroup(name="Tools", skills=["SAP", "sap", "Month end", "NetSuite"])],
            "certificates": [1, 7],
            "missing": ["UAE VAT."],
            **changes,
        }
    )


def test_code_puts_in_what_must_not_change() -> None:
    writer = cv_writer(ACCOUNTANT, 0)
    built = writer.build(cv_text())
    draft = built.document
    assert isinstance(draft, CvDraft)
    basics = draft.cv.basics
    assert (basics.name, basics.phone) == ("Asha Example", "+91 90000 00001")
    assert (basics.location, basics.headline) == ("Pune, India", "Accountant, supplier payments")
    assert basics.links[0].url == "linkedin.com/in/asha-example"
    assert [(j.title, j.start, j.end) for j in draft.cv.experience] == [
        ("Accountant", "Mar 2022", "Present"),
        ("Accounts Assistant", "Jun 2019", "Feb 2021"),
    ]
    assert draft.cv.experience[0].highlights == ["Ran payments, weekly"]
    assert draft.cv.education == ACCOUNTANT.cv.education
    assert [c.name for c in draft.cv.certifications] == ["Advanced Excel"]
    assert draft.cv.skills[0].skills == ["SAP", "Month end", "NetSuite"]
    assert draft.missing == ["UAE VAT"]
    assert built.problems == []
    # A skill in the customer's own words needs no second look.
    checked = [s.text for s in built.statements if s.where == "Skills"]
    assert checked == ["NetSuite"]


def test_a_skill_counts_only_as_a_whole_word() -> None:
    lines = [
        Line(text="Headline of their CV: Excellent analyst, asap"),
        Line(text="We asked: Have you used NetSuite? They answered: No"),
        Line(text="Skills in their CV: C++, Month-end closing"),
        Line(text="Job posting 1: Python", posting=True),
    ]
    group = SkillGroup(skills=["Excel", "SAP", "NetSuite", "Python", "C++", "C#", "month end"])
    kept, unsaid = listed_skills([group], lines)
    assert len(kept[0].skills) == 7
    assert unsaid == {"Excel", "SAP", "NetSuite", "Python", "C#"}


def test_projects_keep_their_names() -> None:
    from evals.core_people import GRADUATE

    draft = cv_text(
        jobs=[], projects=[ProjectBullets(project=1, bullets=["Wrote the API."])], certificates=[]
    )
    built = cv_writer(GRADUATE, 0).build(draft)
    assert isinstance(built.document, CvDraft)
    assert [p.name for p in built.document.cv.projects] == ["Bus tracker"]
    assert built.document.cv.projects[0].highlights == ["Wrote the API."]


@pytest.mark.parametrize(
    ("summary", "problem"),
    [
        ("A results-driven accountant.", "stock phrases: results-driven"),
        ("Saved X% of costs.", "leaves a gap"),
        ("Ready for Palm Example Trading.", "company of a posting"),
        ("Holds a visit visa.", 'mentions "visa"'),
        ("Great at closing!", "exclamation mark"),
        ("word " * 95, "summary is too long"),
        ("", "are empty"),
    ],
)
def test_what_a_cv_must_not_say(summary: str, problem: str) -> None:
    built = cv_writer(ACCOUNTANT, 0).build(cv_text(summary=summary))
    assert any(problem in p for p in built.problems), built.problems


def linkedin_text(**changes: Any) -> LinkedinText:
    change = Suggestion(suggested="Accountant | SAP", why="It says what you do.")
    about = Suggestion(suggested="I pay suppliers.\n\nI look for a role.", why="Clear.")
    job = JobSuggestion(
        job=1, suggested="I run payments.\nI check the work of 2 people.", why="New."
    )
    return LinkedinText(
        **{
            "headline": change,
            "about": about,
            "jobs": [job],
            "top_skills": ["SAP", "Excel"],
            "more_skills": ["Tally", "sap"],
            "remove_skills": ["microsoft word", "SAP", "Cooking"],
            "posts": [{"idea": f"Idea {n}.", "opening": "We paid late."} for n in range(5)],
            **changes,
        }
    )


def test_linkedin_shows_what_is_there_now() -> None:
    built = linkedin_writer(ACCOUNTANT).build(linkedin_text())
    doc = built.document
    assert isinstance(doc, LinkedinDoc)
    assert doc.target == "Senior Accountant"
    assert doc.headline.now == "Looking for new opportunities"
    assert doc.about.suggested == "I pay suppliers.\n\nI look for a role."
    assert (doc.jobs[0].company, doc.jobs[0].now) == ("Sample Traders", None)
    assert doc.skills.first == ["SAP", "Excel"]
    assert doc.skills.add == ["Tally"]
    # Only what is on the profile, and never what we just said to show.
    assert doc.skills.remove == ["Microsoft Word"]
    assert built.problems == []
    kinds = {s.text: s.published for s in built.statements}
    assert kinds["I pay suppliers."] and kinds["We paid late."]
    assert not kinds["Idea 1."] and not kinds["It says what you do."]


def roadmap_text(weeks: int = 13) -> RoadmapText:
    role = {"title": "Accountant", "fit": "now", "why": "You do this today."}
    return RoadmapText.model_validate(
        {
            "standing": "You close the books. VAT is new to you.",
            "roles": [role, {**role, "title": "Senior Accountant", "fit": "stretch"}],
            "gaps": [{"gap": "UAE VAT", "action": "Take a course.", "week": 6}],
            "weeks": [
                {"week": n, "focus": "Apply", "tasks": ["Apply to 3 jobs.", "Write 1 post."]}
                for n in range(weeks, 0, -1)
            ],
            "checkpoints": [{"week": 4, "good": "9 sent.", "otherwise": "Ask us."}],
        }
    )


def test_a_roadmap_has_every_week_once() -> None:
    built = roadmap_writer(ACCOUNTANT).build(roadmap_text())
    assert isinstance(built.document, RoadmapDoc)
    assert [w.week for w in built.document.weeks] == list(range(1, 14))
    assert built.document.hours == "3 to 5"
    assert built.problems == []
    assert not any(s.published for s in built.statements)
    short = roadmap_writer(ACCOUNTANT).build(roadmap_text(12))
    assert any("every week once" in p for p in short.problems)
    paid = roadmap_text()
    paid.standing = "You can earn AED 12,000."
    assert any("money" in p for p in roadmap_writer(ACCOUNTANT).build(paid).problems)


def test_the_documents_match_the_shared_sample() -> None:
    """The same file is checked against the zod schemas in packages/shared."""
    sample = json.loads((FIXTURES / "results-sample.json").read_text(encoding="utf-8"))
    cv = json.loads((FIXTURES / "cv-sample.json").read_text(encoding="utf-8"))
    draft = {"cv": cv, "missing": sample["missing"]}
    assert CvDraft.model_validate(draft).model_dump() == draft
    assert LinkedinDoc.model_validate(sample["linkedin"]).model_dump() == sample["linkedin"]
    assert RoadmapDoc.model_validate(sample["roadmap"]).model_dump() == sample["roadmap"]
    assert [Check.model_validate(c).model_dump() for c in sample["checks"]] == sample["checks"]


def test_sentences_and_dashes() -> None:
    assert sentences("Worked at Example Co. Ltd. in Pune. Led 3 people.\nWrote 2.5 pages") == [
        "Worked at Example Co. Ltd. in Pune.",
        "Led 3 people.",
        "Wrote 2.5 pages",
    ]
    assert clean("Paid — on time – always, 2019–2021") == "Paid, on time, always, 2019–2021"


# Write, check, write again ------------------------------------------------------


def fake_writing(monkeypatch: pytest.MonkeyPatch, rounds: list[list[str]]) -> list[str]:
    """Each round: the verdicts of a draft's two sentences. Returns what was asked."""
    asked: list[str] = []

    async def run_task(task: str, agent: object, request: str) -> tuple[Week, Usage]:
        asked.append(request)
        return Week(week=len(asked), focus="f", tasks=[]), USAGE

    async def fact_check(statements: list[Statement], lines: list[Line]) -> Any:
        verdicts = rounds[len(asked) - 1]
        return [
            Check.model_validate({"where": "x", "text": f"S{n}", "verdict": v, "note": "why"})
            for n, v in enumerate(verdicts)
        ], [USAGE]

    monkeypatch.setattr(writing, "make_agent", lambda *_: None)
    monkeypatch.setattr(writing, "run_task", run_task)
    monkeypatch.setattr(writing, "fact_check", fact_check)
    return asked


def writer(problems: list[str] | None = None) -> Writer[Week]:
    return Writer("core_cv", Week, "REQUEST", LINES, lambda d: Built(d, [], problems or []))


def test_a_clean_draft_is_written_once(monkeypatch: pytest.MonkeyPatch) -> None:
    asked = fake_writing(monkeypatch, [["backed", "advice"]])
    written = asyncio.run(write(writer()))
    assert (len(asked), written.open, len(written.usages)) == (1, 0, 2)


def test_what_is_open_is_written_again_and_the_best_is_kept(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    asked = fake_writing(monkeypatch, [["open", "open"], ["backed", "open"], ["open", "open"]])
    written = asyncio.run(write(writer()))
    assert len(asked) == 3
    assert isinstance(written.document, Week) and written.document.week == 2
    assert (written.open, len(written.usages)) == (1, 6)
    assert 'x: "S0" why' in asked[1] and "<your_last_draft>" in asked[1]
    # The corrections are to the last draft, not piled up.
    assert asked[2].count("<your_last_draft>") == 1


def test_a_problem_nobody_solved_is_marked_for_the_team(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_writing(monkeypatch, [["backed"]] * 3)
    written = asyncio.run(write(writer(["It names Palm."])))
    assert written.open == 1
    assert written.checks[0] == Check(
        where="The whole document", text="It names Palm.", verdict="open"
    )


# The nightly run ----------------------------------------------------------------


class Refusal(Exception):
    def __init__(self, status_code: int) -> None:
        self.status_code = status_code


class FakeResults(Results):
    """The run without a database."""

    def __init__(self) -> None:
        self.refused = False
        self.kept: list[str] = []
        self.given_up: list[str] = []
        self.logged: list[tuple[str, int, str | None]] = []

    def customer(self, enrolment_id: str) -> tuple[str, Customer]:
        if enrolment_id == "broken":
            raise RuntimeError("no form")
        return f"user of {enrolment_id}", SITE_ENGINEER if enrolment_id == "a" else NURSE

    def keep(self, due: Due, written: Written) -> bool:
        self.kept.append(f"{due.enrolment_id}/{due.kind}/{due.target}")
        return due.enrolment_id != "changed"

    def failed(self, due: Due) -> None:
        self.given_up.append(due.enrolment_id)

    def log(self, user_id: str, usages: list[Usage], failed: str | None = None) -> None:
        self.logged.append((user_id, len(usages), failed))


def test_one_document_does_not_stop_the_others(monkeypatch: pytest.MonkeyPatch) -> None:
    requests: list[str] = []

    async def fake_write(writer: Writer[Any]) -> Written:
        requests.append(writer.request)
        if writer.task == "core_roadmap":
            raise RuntimeError("provider down")
        checks = [Check(where="x", text="y", verdict="open")]
        return Written(CvData(), checks if writer.task == "core_linkedin" else [], [USAGE], 1)

    monkeypatch.setattr(run, "write", fake_write)
    now = datetime.now(UTC)
    waiting = [
        Due("a", "cv", 1, now),
        Due("a", "cv", 3, now),
        Due("a", "linkedin", 0, now),
        Due("a", "roadmap", 0, now),
        Due("broken", "cv", 1, now),
        Due("changed", "cv", 2, now),
    ]
    results = FakeResults()
    done = asyncio.run(results.draft_all(waiting, 60))
    assert done == {"clean": 2, "to look at": 1, "failed": 2, "outdated": 1}
    assert results.kept == ["a/cv/1", "a/cv/3", "a/linkedin/0", "changed/cv/2"]
    assert results.given_up == ["a", "broken"]
    assert ("user of a", 0, "core_roadmap") in results.logged
    # Each CV is for its own posting.
    assert "Title: Project Engineer" in requests[0] and "Title: QA/QC Engineer" in requests[1]
    # Out of time: nothing is started.
    assert not asyncio.run(results.draft_all(waiting, -1))


def test_no_credit_stops_the_run_and_counts_against_no_draft(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[str] = []

    async def no_credit(writer: Writer[Any]) -> Written:
        calls.append(writer.task)
        raise HTTPException(502) from ExceptionGroup("all", [Refusal(402), Refusal(402)])

    monkeypatch.setattr(run, "write", no_credit)
    waiting = [Due("a", "cv", n % 3 + 1, datetime.now(UTC)) for n in range(20)]
    results = FakeResults()
    assert asyncio.run(results.draft_all(waiting, 60)) == {"refused": len(calls)}
    assert len(calls) <= run.AT_ONCE
    assert results.given_up == []


def test_only_a_refusal_of_everything_is_one() -> None:
    assert provider_refuses(Refusal(402)) and provider_refuses(Refusal(503))
    assert not provider_refuses(Refusal(400)) and not provider_refuses(TimeoutError())
    assert not provider_refuses(ExceptionGroup("all", [Refusal(429), TimeoutError()]))
    assert not provider_refuses(HTTPException(502))


def test_without_a_key_nothing_runs(capsys: pytest.CaptureFixture[str]) -> None:
    assert run.main([]) == 0
    assert "Skipped" in capsys.readouterr().out

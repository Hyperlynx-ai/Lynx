"""Candidate search index (6.1): the document, years of experience, the indexer's batching."""

import os
import uuid
from datetime import UTC, date, datetime
from typing import Any

import pytest

from lynx_ai.jobs.embed import EmbeddingError
from lynx_ai.search import __main__ as cli
from lynx_ai.search import indexer as indexer_module
from lynx_ai.search.document import (
    DOCUMENT_CHARS,
    MAX_SKILLS,
    document_from_rows,
    years_of_experience,
)
from lynx_ai.search.indexer import CandidateIndexer, IndexSummary, Pending

TODAY = date(2026, 12, 9)

CANDIDATE = {
    "user_id": "22222222-2222-2222-2222-222222222222",
    "target_roles": ["Data Analyst", "BI Analyst"],
    "countries": ["AE", "NL"],
    "experience_level": "mid",
    "education_level": "masters",
    "visa_status": "needs_sponsorship",
    "current_location": "Pune, India",
}
# Synthetic CV (policy PRIV-01).
CV = {
    "basics": {
        "name": "Synthetic Person",
        "email": "synthetic@example.test",
        "phone": "+910000000000",
        "headline": "Data analyst",
        "summary": "Analyst who builds dashboards for retail teams.",
    },
    "skills": [{"name": "Data", "skills": ["SQL", "Python", "sql ", "Power  BI"]}],
    "projects": [{"name": "Churn", "technologies": ["dbt", "Python"]}],
    "experience": [
        {
            "title": "Data Analyst",
            "company": "Example Retail",
            "start": "Mar 2022",
            "end": "Present",
            "highlights": ["Built the weekly sales dashboard", "Cut report time by half"],
        },
        {"title": "Junior Analyst", "company": "Example Bank", "start": "2019", "end": "2021"},
    ],
    "education": [{"degree": "MSc", "field": "Statistics", "institution": "Example University"}],
    "languages": [{"name": "English", "level": "fluent"}, {"name": "Hindi"}],
    "certifications": [{"name": "Example Cloud Data Associate"}],
}


# -- Years of experience ------------------------------------------------------


def test_years_from_month_and_year_dates() -> None:
    jobs = [{"start": "Mar 2022", "end": "Present"}]
    assert years_of_experience(jobs, TODAY) == 4.8  # Mar 2022 to Dec 2026: 57 months


def test_a_year_alone_counts_as_mid_year() -> None:
    assert years_of_experience([{"start": "2016", "end": "2018"}], TODAY) == 2.0


def test_numeric_dates_and_an_empty_end_mean_until_now() -> None:
    assert years_of_experience([{"start": "01/2025", "end": None}], TODAY) == 1.9
    assert years_of_experience([{"start": "2024-12", "end": "2025-12"}], TODAY) == 1.0


def test_overlapping_jobs_count_once() -> None:
    jobs = [
        {"start": "Jan 2020", "end": "Jan 2022"},
        {"start": "Jan 2021", "end": "Jan 2023"},  # overlaps the first by a year
        {"start": "Jan 2024", "end": "Jan 2025"},
    ]
    assert years_of_experience(jobs, TODAY) == 4.0


def test_jobs_without_readable_dates_or_in_the_future_are_left_out() -> None:
    assert years_of_experience([{"start": "", "end": "2020"}], TODAY) is None
    assert years_of_experience([{"start": "soon", "end": ""}], TODAY) is None
    assert years_of_experience([{"start": "Jan 2028", "end": ""}], TODAY) is None
    assert years_of_experience([{"start": "2023", "end": "2021"}], TODAY) is None
    assert years_of_experience(["not a job", {"start": "Jun 2026"}], TODAY) == 0.5


def test_an_end_date_after_today_stops_today() -> None:
    assert years_of_experience([{"start": "Dec 2025", "end": "Dec 2030"}], TODAY) == 1.0


# -- The document -------------------------------------------------------------


def test_document_holds_profile_and_cv_fields() -> None:
    doc = document_from_rows(CANDIDATE, CV, TODAY)
    assert doc.headline == "Data analyst"
    assert doc.skills == ["sql", "python", "power bi", "dbt"]
    assert doc.languages == ["english", "hindi"]
    assert doc.years_experience == 6.8  # 57 months, plus 2019 to 2021 (24 months)
    for expected in [
        "Target roles: Data Analyst, BI Analyst",
        "Wants to work in: United Arab Emirates, Netherlands",
        "Based in: Pune, India",
        "Work authorization: needs visa sponsorship",
        "Years of experience: 6.8",
        "Data Analyst at Example Retail (Mar 2022 to Present): Built the weekly sales dashboard",
        "Education: MSc, Statistics, Example University",
        "Certifications: Example Cloud Data Associate",
    ]:
        assert expected in doc.text


def test_document_never_holds_the_name_or_contact_details() -> None:
    text = document_from_rows(CANDIDATE, CV, TODAY).text
    for private in ["Synthetic Person", "synthetic@example.test", "+910000000000"]:
        assert private not in text


def test_document_copes_with_a_sparse_cv() -> None:
    doc = document_from_rows({"target_roles": [], "countries": []}, {"basics": None}, TODAY)
    assert doc.text == ""
    assert doc.headline is None and doc.skills == [] and doc.years_experience is None
    first_job = document_from_rows({}, {"experience": [{"title": "Nurse"}]}, TODAY)
    assert first_job.headline == "Nurse"


def test_document_limits() -> None:
    many = {"skills": [{"skills": [f"skill {n}" for n in range(200)]}], "basics": {}}
    doc = document_from_rows(CANDIDATE, many, TODAY)
    assert len(doc.skills) == MAX_SKILLS
    huge = {"basics": {"summary": "x" * 10_000, "headline": "h" * 500}, "experience": []}
    doc = document_from_rows(CANDIDATE, huge, TODAY)
    assert len(doc.text) <= DOCUMENT_CHARS
    assert doc.headline is not None and len(doc.headline) == 200


def test_the_hash_follows_the_text() -> None:
    a = document_from_rows(CANDIDATE, CV, TODAY)
    assert a.hash() == document_from_rows(CANDIDATE, CV, TODAY).hash()
    moved = {**CANDIDATE, "countries": ["DE"]}
    assert a.hash() != document_from_rows(moved, CV, TODAY).hash()


# -- The indexer's batching (no database, no network) -------------------------


class FakeIndexer(CandidateIndexer):
    def __init__(self, pending: list[Pending], broken: set[str] | None = None) -> None:
        super().__init__(engine=None)  # type: ignore[arg-type]
        self.pending = {p.user_id: p for p in pending}
        self.broken = broken or set()
        self.saved: dict[str, str | None] = {}
        self.failures: list[str] = []

    def candidates(self, requested_only: bool) -> list[str]:
        return list(self.pending)

    def read(self, user_id: str) -> Pending:
        if user_id in self.broken:
            raise RuntimeError("unreadable")
        return self.pending[user_id]

    def save(self, pending: Pending, started: datetime, vector: str | None) -> None:
        self.saved[pending.user_id] = vector

    def record_failure(self, user_id: str) -> None:
        self.failures.append(user_id)


def pending(user_id: str, *, cv: bool = True, same_hash: bool = False) -> Pending:
    doc = document_from_rows(CANDIDATE, CV, TODAY) if cv else None
    previous = doc.hash() if doc and same_hash else None
    return Pending(user_id, "v-" + user_id if cv else None, doc, previous)


@pytest.fixture
def calls(monkeypatch: pytest.MonkeyPatch) -> list[list[str]]:
    seen: list[list[str]] = []

    def fake_embed(texts: list[str], input_type: str, http: Any = None) -> list[list[float]]:
        assert input_type == "passage"
        seen.append(list(texts))
        return [[0.5] * 3 for _ in texts]

    monkeypatch.setattr(indexer_module, "embed", fake_embed)
    monkeypatch.setattr(indexer_module, "REQUEST_GAP", 0)
    return seen


def test_changed_documents_are_embedded_together(calls: list[list[str]]) -> None:
    fake = FakeIndexer([pending("a"), pending("b"), pending("c", same_hash=True)])
    summary = fake.run(requested_only=True)
    assert len(calls) == 1 and len(calls[0]) == 2  # "c" didn't change: no embedding
    assert fake.saved == {"a": "[0.5,0.5,0.5]", "b": "[0.5,0.5,0.5]", "c": None}
    assert (summary.listed, summary.embedded, summary.failed) == (3, 2, 0)


def test_a_candidate_without_a_cv_is_saved_unlisted(calls: list[list[str]]) -> None:
    fake = FakeIndexer([pending("a", cv=False)])
    summary = fake.run(requested_only=True)
    assert calls == [] and fake.saved == {"a": None}
    assert summary.without_cv == 1 and summary.listed == 0


def test_one_broken_candidate_doesnt_stop_the_others(calls: list[list[str]]) -> None:
    fake = FakeIndexer([pending("a"), pending("b")], broken={"a"})
    summary = fake.run(requested_only=True)
    assert fake.failures == ["a"] and list(fake.saved) == ["b"]
    assert summary == IndexSummary(candidates=2, listed=1, embedded=1, failed=1)


def test_an_embedding_outage_keeps_the_requests(monkeypatch: pytest.MonkeyPatch) -> None:
    def down(*args: Any, **kwargs: Any) -> list[list[float]]:
        raise EmbeddingError("embedding service busy (retries used up)")

    monkeypatch.setattr(indexer_module, "embed", down)
    monkeypatch.setattr(indexer_module, "REQUEST_GAP", 0)
    fake = FakeIndexer([pending("a"), pending("b", same_hash=True)])
    summary = fake.run(requested_only=True)
    # "a" needed an embedding: not saved, so its request stays for the next run.
    assert fake.failures == ["a"] and fake.saved == {"b": None}
    assert summary.failed == 1 and summary.listed == 1


def test_the_command_skips_without_the_embedding_key(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.delenv("NVIDIA_API_KEY", raising=False)
    assert cli.main(["index", "--requested"]) == 0
    assert "Skipped index" in capsys.readouterr().out


def test_the_daily_run_deletes_old_searches_first(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from lynx_ai.search import indexer

    monkeypatch.delenv("NVIDIA_API_KEY", raising=False)
    monkeypatch.setattr(cli, "get_engine", lambda: None)
    monkeypatch.setattr(indexer.CandidateIndexer, "forget_old_searches", lambda self: 3)
    assert cli.main(["index", "--all"]) == 0
    out = capsys.readouterr().out
    assert "Deleted 3 recruiter searches over 30 days old." in out
    assert "Skipped index" in out


# -- Against the local database (opt-in) --------------------------------------


@pytest.mark.skipif(
    os.environ.get("RUN_DB_TESTS") != "1",
    reason="opt-in: start the local database (pnpm db:start), then set RUN_DB_TESTS=1",
)
def test_indexer_against_the_local_database(calls: list[list[str]]) -> None:
    from sqlalchemy import text

    from lynx_ai import db

    db.get_engine.cache_clear()
    engine = db.get_engine()
    user = str(uuid.uuid4())
    cv_id, version_id = str(uuid.uuid4()), str(uuid.uuid4())
    with engine.begin() as conn:
        conn.execute(
            text("insert into auth.users (id, email) values (:id, :email)"),
            {"id": user, "email": f"search-{user[:8]}@example.test"},
        )
        conn.execute(
            text(
                "insert into public.candidates (user_id, target_roles, countries, experience_level,"
                " visible_to_recruiters, onboarded_at) values (:id, '{Data Analyst}', '{NL}',"
                " 'mid', true, now())"
            ),
            {"id": user},
        )
    try:
        # Visible, onboarded, no CV yet: indexed as unlisted.
        idx = CandidateIndexer(engine, today=TODAY)
        assert user in idx.candidates(requested_only=True)
        idx.index([user])
        row = _row(engine, user)
        assert row is not None
        assert row["listed"] is False and row["requested_at"] is None
        assert row["indexed_at"] is not None

        with engine.begin() as conn:
            conn.execute(
                text(
                    "insert into public.cvs (id, user_id, storage_path, file_name, media_type,"
                    " status) values (:cv, :id, :path, 'cv.pdf', 'application/pdf', 'parsed')"
                ),
                {"cv": cv_id, "id": user, "path": f"{user}/cv.pdf"},
            )
            conn.execute(
                text(
                    "insert into public.cv_versions (id, cv_id, user_id, version, source, data)"
                    " values (:v, :cv, :id, 1, 'parsed', cast(:data as jsonb))"
                ),
                {"v": version_id, "cv": cv_id, "id": user, "data": _json(CV)},
            )
        asked = _row(engine, user)
        assert asked is not None and asked["requested_at"] is not None  # the trigger asked

        # The fake embeddings have 3 dimensions; the column takes 768.
        monkey = pytest.MonkeyPatch()
        monkey.setattr(
            indexer_module, "embed", lambda texts, *_a, **_k: [[0.01] * 768 for _ in texts]
        )
        try:
            summary = idx.index([user])
        finally:
            monkey.undo()
        assert summary.listed == 1 and summary.embedded == 1
        row = _row(engine, user)
        assert row is not None
        assert row["listed"] is True and str(row["cv_version_id"]) == version_id
        assert row["skills"] == ["sql", "python", "power bi", "dbt"]
        assert float(row["years_experience"]) == 6.8 and row["requested_at"] is None

        # Opting out removes the row, and a later run can't bring it back.
        with engine.begin() as conn:
            conn.execute(
                text(
                    "update public.candidates set visible_to_recruiters = false where user_id = :id"
                ),
                {"id": user},
            )
        idx.save(
            Pending(user, version_id, document_from_rows(CANDIDATE, CV, TODAY), None),
            datetime.now(UTC),
            None,
        )
        assert _row(engine, user) is None
    finally:
        with engine.begin() as conn:
            conn.execute(text("delete from auth.users where id = :id"), {"id": user})


def _row(engine: Any, user: str) -> dict[str, Any] | None:
    from sqlalchemy import text

    with engine.connect() as conn:
        found = (
            conn.execute(
                text(
                    "select listed, cv_version_id, skills, years_experience, requested_at,"
                    " indexed_at from public.candidate_search where user_id = :id"
                ),
                {"id": user},
            )
            .mappings()
            .first()
        )
    return dict(found) if found else None


def _json(value: Any) -> str:
    import json

    return json.dumps(value)

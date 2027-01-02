"""Matching: profile building, scoring signals, labels, re-rank input (no network)."""

import json
import os
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from lynx_ai.embeddings import embedding_settings
from lynx_ai.jobs import embed, matching
from lynx_ai.jobs.matching import Profile, profile_from_rows, score_job

NOW = datetime(2026, 11, 27, tzinfo=UTC)

CANDIDATE = {
    "user_id": "11111111-1111-1111-1111-111111111111",
    "target_roles": ["Data Analyst"],
    "countries": ["AE", "DE"],
    "experience_level": "fresher",
    "education_level": "bachelors",
    "pathways": ["first_job"],
}
CV = {
    "basics": {"headline": "Graduate data analyst", "summary": "Synthetic test profile."},
    "skills": [{"name": "Data", "skills": ["SQL", "Python", "Tableau"]}],
    "projects": [{"name": "Dashboards", "technologies": ["Power BI", "SQL"]}],
    "experience": [{"title": "Data Intern", "company": "Example Co"}],
    "education": [{"degree": "BSc", "field": "Statistics", "institution": "Example University"}],
}


def job(**overrides):
    base = {
        "id": "j1",
        "title": "Junior Data Analyst",
        "company": "Acme",
        "field": "data_ai",
        "seniority": "entry",
        "employment_type": "full_time",
        "description": "You will write SQL and build Tableau dashboards.",
        "similarity": 0.68,
        "posted_at": NOW - timedelta(days=2),
    }
    return {**base, **overrides}


def test_profile_from_onboarding_cv_and_facts() -> None:
    profile = profile_from_rows(CANDIDATE, CV, ["Wants to work in fintech"])
    assert profile.skills == ["SQL", "Python", "Tableau", "Power BI"]
    assert profile.experience == ["Data Intern at Example Co"]
    assert profile.fields() == {"data_ai"}
    text = profile.text()
    assert "Target roles: Data Analyst" in text and "fintech" in text
    assert profile.hash() == profile_from_rows(CANDIDATE, CV, ["Wants to work in fintech"]).hash()
    assert profile.hash() != profile_from_rows(CANDIDATE, CV, []).hash()


def test_a_profile_without_a_cv_still_works() -> None:
    profile = profile_from_rows(CANDIDATE, None, [])
    assert profile.skills == [] and "Data Analyst" in profile.text()


def test_field_skills_and_level_raise_the_score() -> None:
    profile = profile_from_rows(CANDIDATE, CV, [])
    fields = profile.fields()
    good, signals = score_job(profile, fields, job(), NOW)
    assert signals == {"field": True, "skills": ["SQL", "Tableau"]}
    other_field, _ = score_job(profile, fields, job(field="sales", description=""), NOW)
    senior, _ = score_job(
        profile, fields, job(title="Senior Data Analyst", seniority="senior"), NOW
    )
    assert good > other_field and good > senior
    assert matching.label(good) in {"strong", "good"}


def test_internships_suit_students_not_experienced_people() -> None:
    student = Profile(user_id="s", level="student", pathways=["internship"])
    lead = Profile(user_id="l", level="lead")
    intern = job(employment_type="internship", seniority="entry")
    assert score_job(student, set(), intern, NOW)[0] > score_job(lead, set(), intern, NOW)[0]


def test_skills_match_whole_words_only() -> None:
    profile = Profile(user_id="x", skills=["R", "Go", "Excel"])
    hits = matching._skill_hits(profile.skills, job(description="Great organisational skills"))
    assert hits == []


def test_labels_and_template_reasons() -> None:
    assert [matching.label(s) for s in (0.7, 0.5, 0.35, 0.1)] == ["strong", "good", "partial", None]
    reason = matching.template_reason(job(), {"field": True, "skills": ["SQL", "Tableau"]})
    assert reason == "In your field (data and AI) and mentions SQL, Tableau."
    assert matching.template_reason(job(), {"field": False, "skills": []}).startswith("Similar")


def test_rerank_input_numbers_jobs_and_fences_data() -> None:
    profile = profile_from_rows(CANDIDATE, CV, [])
    prompt = matching.rerank_input(profile, [job(), job(title="Analyst", remote=True)])
    assert prompt.startswith("<profile>") and "</jobs>" in prompt
    assert (
        "1. Junior Data Analyst" in prompt and "2. Analyst" in prompt and "place: remote" in prompt
    )


def vectors(*values: float) -> dict:
    """Google's answer: one vector per text."""
    return {"embeddings": [{"values": [value] * 768} for value in values]}


def test_embeddings_request_and_retry(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(embed.time, "sleep", lambda s: None)
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        if len(calls) == 1:
            return httpx.Response(429)
        return httpx.Response(200, json=vectors(0.1, 0.2))

    http = httpx.Client(transport=httpx.MockTransport(handler))
    assert embed.embed(["a", "b"], "query", http, api_key="test") == [[0.1] * 768, [0.2] * 768]
    assert len(calls) == 2
    assert calls[1].headers["x-goog-api-key"] == "test" and "test" not in str(calls[1].url)
    assert embed.to_pgvector([0.5, -0.25]) == "[0.5,-0.25]"
    with pytest.raises(embed.EmbeddingError, match="GOOGLE_API_KEY"):
        embed.embed(["a"], "passage", http, api_key=None)


def outage(kind: str, calls: list[int]) -> httpx.Client:
    """A client whose every request meets the same outage."""

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(1)
        if kind == "timeout":
            raise httpx.ReadTimeout("The read operation timed out", request=request)
        if kind == "degraded":
            detail = "Function id 'x': DEGRADED function cannot be invoked"
            return httpx.Response(400, json={"status": 400, "detail": detail})
        return httpx.Response(503)

    return httpx.Client(transport=httpx.MockTransport(handler))


@pytest.mark.parametrize(("kind", "tries"), [("timeout", 2), ("degraded", 1), ("busy", 4)])
def test_an_outage_is_reported_as_one(
    monkeypatch: pytest.MonkeyPatch, kind: str, tries: int
) -> None:
    monkeypatch.setattr(embed.time, "sleep", lambda s: None)
    calls: list[int] = []
    with pytest.raises(embed.EmbeddingUnavailable) as caught:
        embed.embed(["a"], "query", outage(kind, calls), api_key="secret-test-key")
    assert len(calls) == tries
    assert "secret-test-key" not in str(caught.value)


def test_one_timeout_is_retried(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(embed.time, "sleep", lambda s: None)
    calls: list[int] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(1)
        if len(calls) == 1:
            raise httpx.ReadTimeout("slow", request=request)
        return httpx.Response(200, json=vectors(0.1))

    http = httpx.Client(transport=httpx.MockTransport(handler))
    assert embed.embed(["a"], "query", http, api_key="test") == [[0.1] * 768]


def test_an_outage_stops_the_batch_instead_of_going_job_by_job(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(embed.time, "sleep", lambda s: None)
    monkeypatch.setenv("GOOGLE_API_KEY", "test")
    calls: list[int] = []
    with pytest.raises(embed.EmbeddingUnavailable):
        embed._embed_batch([job(id=str(i)) for i in range(50)], outage("degraded", calls))
    assert len(calls) == 1


def test_a_rejected_job_is_skipped_and_the_others_kept(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(embed.time, "sleep", lambda s: None)
    monkeypatch.setenv("GOOGLE_API_KEY", "test")

    def handler(request: httpx.Request) -> httpx.Response:
        asked = json.loads(request.read())["requests"]
        texts = [r["content"]["parts"][0]["text"] for r in asked]
        if any(t.startswith("title: Unreadable") for t in texts):
            return httpx.Response(400, json={"detail": "bad input"})
        return httpx.Response(200, json=vectors(*[0.1] * len(texts)))

    http = httpx.Client(transport=httpx.MockTransport(handler))
    batch = [job(id="a"), job(id="b", title="Unreadable"), job(id="c")]
    assert [row["id"] for row, _ in embed._embed_batch(batch, http)] == ["a", "c"]


@pytest.mark.skipif(
    os.environ.get("RUN_DB_TESTS") != "1",
    reason="opt-in: start the local database (pnpm db:start), then set RUN_DB_TESTS=1",
)
def test_a_new_model_embeds_old_jobs_again(monkeypatch: pytest.MonkeyPatch) -> None:
    """9.1: jobs of another model are embedded again, and not matched until then."""
    from sqlalchemy import text

    from lynx_ai.db import get_engine

    get_engine.cache_clear()
    engine = get_engine()
    model = embedding_settings().model
    old = "[" + ",".join(["0.01"] * 768) + "]"
    asked: list[str | None] = []

    def fake(texts, _type, _http=None, _key=None, titles=None):
        asked.extend(titles or [])
        return [[0.02] * 768 for _ in texts]

    def models() -> dict[str, str | None]:
        with engine.connect() as conn:
            found = conn.execute(
                text(
                    "select external_id, embedding_model from public.jobs"
                    " where external_id like 'model-test-%'"
                )
            )
            return {row[0]: row[1] for row in found}

    def matched() -> set[str]:
        profile = Profile(user_id="x", countries=["ZZ"])
        return {j["title"] for j in matching.Matcher(engine).nearest_jobs(profile, old)}

    try:
        with engine.begin() as conn:
            for name, made_by in (("old", None), ("other", "google:other"), ("new", model)):
                conn.execute(
                    text(
                        "insert into public.jobs (source_id, external_id, url, title, dedupe_key,"
                        " country, first_seen_at, embedding, embedding_model) values ('hyperlynx',"
                        " :id, '/x', :id, :id, 'ZZ', now() + interval '1 day',"
                        " cast(:e as extensions.halfvec), :model)"
                    ),
                    {"id": f"model-test-{name}", "e": old, "model": made_by},
                )
        assert matched() == {"model-test-new"}
        monkeypatch.setattr(embed, "embed", fake)
        monkeypatch.setattr(embed.time, "sleep", lambda s: None)
        assert embed.embed_jobs(engine, limit=2) == 2  # newest first: ours
        assert sorted(asked, key=str) == ["model-test-old", "model-test-other"]
        assert set(models().values()) == {model}
        assert matched() == {"model-test-old", "model-test-other", "model-test-new"}
    finally:
        with engine.begin() as conn:
            conn.execute(text("delete from public.jobs where external_id like 'model-test-%'"))

import json
from pathlib import Path

import pytest

from interview_agent.config import (
    DEFAULT_API_HOSTS,
    api_hosts,
    host_allowed,
    models_file,
    realtime_model,
)
from interview_agent.job import parse_job_metadata

ID = "0f8fad5b-d9cb-469f-a165-70867728950e"
KEY = "k" * 32


def meta(**changes: object) -> str:
    return json.dumps(
        {"interview_id": ID, "api_url": "https://lynx-api-silk.vercel.app", "key": KEY} | changes
    )


def test_the_shipped_models_file_names_the_interviewer() -> None:
    spec = realtime_model({})
    assert spec.provider == "google"
    assert spec.model
    assert spec.name == f"google:{spec.model}"
    assert models_file({}).name == "models.yaml"


def test_the_model_can_be_overridden_like_in_services_ai() -> None:
    spec = realtime_model({"LYNX_MODEL_INTERVIEW_REALTIME": "google:other-live, ignored:fallback"})
    assert (spec.provider, spec.model) == ("google", "other-live")


def test_a_missing_model_is_a_clear_error(tmp_path: Path) -> None:
    config = tmp_path / "models.yaml"
    config.write_text("tasks: {}\n", encoding="utf-8")
    with pytest.raises(ValueError, match="interview_realtime"):
        realtime_model({"LYNX_MODELS_FILE": str(config)})


def test_hosts_match_exactly_or_by_suffix() -> None:
    assert host_allowed("lynx-api-silk.vercel.app", DEFAULT_API_HOSTS)
    assert host_allowed(
        "lynx-api-git-feat-x-sujaan-bhattacharyyas-projects.vercel.app", DEFAULT_API_HOSTS
    )
    assert not host_allowed("evil.vercel.app", DEFAULT_API_HOSTS)
    assert not host_allowed("lynx-api-silk.vercel.app.evil.test", DEFAULT_API_HOSTS)
    assert api_hosts({"INTERVIEW_API_HOSTS": "a.test, .b.test"}) == ("a.test", ".b.test")


def test_valid_metadata_is_read() -> None:
    job = parse_job_metadata(meta(api_url="https://lynx-api-silk.vercel.app/"), DEFAULT_API_HOSTS)
    assert job.interview_id == ID
    assert job.api_url == "https://lynx-api-silk.vercel.app"
    assert KEY not in repr(job)


def test_localhost_may_use_http() -> None:
    job = parse_job_metadata(meta(api_url="http://localhost:4000"), DEFAULT_API_HOSTS)
    assert job.api_url == "http://localhost:4000"


@pytest.mark.parametrize(
    ("raw", "message"),
    [
        ("not json", "JSON"),
        ("[]", "object"),
        (meta(interview_id="nope"), "interview_id"),
        (meta(key="short"), "key"),
        (meta(api_url="http://lynx-api-silk.vercel.app"), "https"),
        (meta(api_url="https://evil.example"), "not allowed"),
        (meta(api_url="https://lynx-api-silk.vercel.app/?x=1"), "plain"),
    ],
)
def test_bad_metadata_is_refused(raw: str, message: str) -> None:
    with pytest.raises(ValueError, match=message):
        parse_job_metadata(raw, DEFAULT_API_HOSTS)

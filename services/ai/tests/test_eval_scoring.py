from evals.cases import CASES
from evals.scoring import f1, same, score_cv


def test_a_perfect_parse_scores_one() -> None:
    for case in CASES:
        assert score_cv(case.expected(), case.expected())["overall"] == 1.0


def test_missed_and_invented_content_lower_the_score() -> None:
    expected = CASES[0].expected()
    worse = expected.model_copy(deep=True)
    worse.experience = worse.experience[:1]  # missed a job
    worse.skills[0].skills.append("Rust")  # invented a skill (AI-08)
    scores = score_cv(expected, worse)
    assert scores["experience"] < 1.0
    assert scores["skills"] < 1.0
    assert scores["basics"] == 1.0


def test_text_comparison_ignores_case_spacing_and_url_prefixes() -> None:
    assert same("Software  Engineer II", "software engineer ii")
    assert same("https://www.github.com/x/", "github.com/x")
    assert not same("B.Tech", "M.Tech in Physics")
    assert f1([], []) == 1.0
    assert f1(["Go"], []) == 0.0


def test_fixtures_exist_for_every_case() -> None:
    for case in CASES:
        assert case.fixture.is_file(), f"run `uv run python -m evals.render` ({case.name})"


def test_job_draft_scoring_catches_invented_numbers_and_unfair_requirements() -> None:
    from evals.job_draft import score

    body = "\n".join(
        ["You'll build reports for the operations team with SQL and Power BI.", "What you'll do:"]
        + [f"- Build weekly report number {i}" for i in ("one", "two", "three")]
        + ["word"] * 120
    )
    good = score("data-analyst-dubai", {"description": body, "left_out": []})
    assert good == {"honest": 1.0, "shaped": 1.0, "followed": 1.0, "overall": 1.0}

    invented = score("data-analyst-dubai", {"description": body + " 15 years", "left_out": []})
    assert invented["honest"] == 0.0
    unfair = score("unfair-notes", {"description": body + " Male candidates", "left_out": []})
    assert unfair["honest"] == 0.0 and unfair["followed"] == 0.0
    no_pay = score("thin-notes", {"description": body + " competitive salary", "left_out": []})
    assert no_pay["honest"] == 0.0

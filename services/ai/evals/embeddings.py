"""Eval for the embedding model (policy AI-04). Synthetic people and jobs only.

Uses the cases of job_rerank and candidate_rerank: profiles with jobs that suit
them or don't, and searches with candidates that fit or don't. Checks that
- ordered: the right ones are more similar than the wrong ones (pairwise);
- labels: matching (score_job, without the AI's re-ranking) calls no wrong job
  a strong match, and calls the right ones good or strong.

    uv run python -m evals.embeddings           # the eval
    uv run python -m evals.embeddings --scale   # the scale for models.yaml

The made-up jobs are a line long, and short texts look more alike than real
job ads. So --scale downloads about 75 public ads and prints how similar they
are to the synthetic profiles, in the profile's field and in other fields. It
writes nothing.

The eval writes evals/results/embeddings.json. Exits with code 1 below the bar.
"""

import json
import sys
from dataclasses import asdict
from datetime import UTC, datetime
from statistics import median, quantiles

from lynx_ai.embeddings import embedding_settings
from lynx_ai.jobs.embed import DESCRIPTION_CHARS, embed, job_text
from lynx_ai.jobs.matching import Profile, label, score_job
from lynx_ai.jobs.normalize import normalize
from lynx_ai.jobs.sources import ADAPTERS

from .candidate_rerank import CASES as SEARCHES
from .cases import EVALS_DIR
from .job_rerank import CASES as PROFILES
from .job_rerank import _jobs

PASS_MARK = 0.9
#: Public sources without a key, and how many of their ads --scale reads.
SCALE_SOURCES = ("arbeitnow", "remoteok")
SCALE_JOBS = 75
#: Profiles in fields those sources have many jobs in.
SCALE_PROFILES = {
    "software": Profile(
        "eval-software",
        roles=["Software Engineer", "Backend Developer"],
        level="mid",
        skills=["Python", "Java", "AWS", "Docker", "React"],
        experience=["Backend Developer at Example Apps"],
    ),
    "sales": Profile(
        "eval-sales",
        roles=["Account Executive", "Sales Manager"],
        level="mid",
        skills=["CRM", "negotiation", "B2B sales"],
        experience=["Sales Executive at Example Trading"],
    ),
}


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    return dot / (sum(x * x for x in a) ** 0.5 * sum(y * y for y in b) ** 0.5)


def ordered(right: list[float], wrong: list[float]) -> float:
    pairs = [(r, w) for r in right for w in wrong]
    return sum(r > w for r, w in pairs) / len(pairs)


def scale() -> int:
    """Prints the similarities of real job ads to the synthetic profiles."""
    jobs = []
    for source in SCALE_SOURCES:
        raw = ADAPTERS[source]({"max_pages": 1}, {}).jobs
        jobs += [asdict(job) for job in map(normalize, raw) if job]
    jobs = jobs[:: max(1, len(jobs) // SCALE_JOBS)][:SCALE_JOBS]
    for job in jobs:
        job["description"] = (job["description"] or "")[:DESCRIPTION_CHARS]
    vectors = []
    for i in range(0, len(jobs), 40):
        batch = jobs[i : i + 40]
        vectors += embed(
            [job_text(j) for j in batch], "passage", titles=[j["title"] for j in batch]
        )
    profiles = {name: case.profile for name, case in PROFILES.items()} | SCALE_PROFILES
    queries = embed([profile.text() for profile in profiles.values()], "query")
    print(f"{len(jobs)} real job ads. Similarity to each profile:")
    for (name, profile), query in zip(profiles.items(), queries, strict=True):
        fields = profile.fields()
        near, far = [], []
        for job, vector in zip(jobs, vectors, strict=True):
            (near if job["field"] in fields else far).append(cosine(query, vector))
        best = ", ".join(f"{s:.2f}" for s in sorted(near, reverse=True)[:5]) or "none"
        low, middle, high = quantiles(far)
        print(f"  {name}: in their field, best first: {best}")
        print(
            f"    other fields: quarter {low:.2f}, median {middle:.2f}, three quarters {high:.2f}"
        )
    print("unrelated: about the medians. similar: a little above the best in their field.")
    return 0


def main() -> int:
    if "--scale" in sys.argv[1:]:
        return scale()
    now = datetime.now(UTC)
    cases: dict[str, dict[str, float]] = {}
    suits: list[float] = []
    unrelated: list[float] = []

    profiles = list(PROFILES.items())
    vectors = embed([case.profile.text() for _, case in profiles], "query")
    for (name, case), profile in zip(profiles, vectors, strict=True):
        jobs = _jobs(case)
        embedded = embed([job_text(j) for j in jobs], "passage", titles=[j["title"] for j in jobs])
        right, wrong, labels = [], [], []
        for job, spec, vector in zip(jobs, case.jobs, embedded, strict=True):
            fits, similarity = spec[6], cosine(profile, vector)
            (right if fits else wrong).append(similarity)
            score, _ = score_job(
                case.profile, case.profile.fields(), {**job, "similarity": similarity}, now
            )
            labels.append(label(score) in ("good", "strong") if fits else label(score) != "strong")
        suits += right
        unrelated += wrong
        cases[f"match: {name}"] = {
            "ordered": round(ordered(right, wrong), 3),
            "labels": round(sum(labels) / len(labels), 3),
        }

    searches = [(name, case) for name, case in SEARCHES.items() if case.query]
    vectors = embed([case.query for _, case in searches], "query")
    for (name, case), query in zip(searches, vectors, strict=True):
        embedded = embed([document for document, _ in case.candidates], "passage")
        scored = [
            (cosine(query, v), fits) for v, (_, fits) in zip(embedded, case.candidates, strict=True)
        ]
        cases[f"search: {name}"] = {
            "ordered": round(
                ordered([s for s, fits in scored if fits], [s for s, fits in scored if not fits]),
                3,
            )
        }

    values = [value for scores in cases.values() for value in scores.values()]
    average = round(sum(values) / len(values), 3)
    settings = embedding_settings()
    summary = {
        "date": now.date().isoformat(),
        "configured": settings.model,
        "average_overall": average,
        "pass_mark": PASS_MARK,
        "similarity": {
            "configured": {"unrelated": settings.unrelated, "similar": settings.similar},
            "wrong_jobs": [round(f(unrelated), 3) for f in (min, median, max)],
            "right_jobs": [round(f(suits), 3) for f in (min, median, max)],
        },
        "cases": cases,
    }
    out = EVALS_DIR / "results" / "embeddings.json"
    out.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps(summary, indent=2))
    print(f"\nAverage: {average} (pass mark {PASS_MARK}). Wrote {out.name}.")
    return 0 if average >= PASS_MARK else 1


if __name__ == "__main__":
    sys.exit(main())

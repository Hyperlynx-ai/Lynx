"""Builds the recruiter search index (chunk 6.1, ADR 0014).

Runs as the database owner from the jobs workflow, after matching:

    CandidateIndexer(engine).run(requested_only=True)

For each candidate the database asked for (public.candidate_search.
requested_at, set by triggers), reads the profile and the matching CV, builds
the search document, embeds it as a passage (only when its text changed) and
stores it. A candidate without a CV stays unlisted (owner, 2026-12-09). Rows
are only updated, never created here: if the candidate stopped being visible
while we worked, the trigger has deleted the row and nothing comes back.
"""

import json
import time
from dataclasses import dataclass
from datetime import UTC, date, datetime

import httpx
from sqlalchemy import Engine, text

from ..jobs.embed import BATCH, REQUEST_GAP, EmbeddingError, embed, to_pgvector
from .document import SearchDocument, document_from_rows

# The CV chosen for matching, else the newest version that isn't tailored to a job
# (the same choice as the matcher).
CV_SQL = (
    "select v.id, v.data from public.cv_versions v where v.user_id = :id"
    " and (v.id = :chosen or v.source <> 'tailored')"
    " order by (v.id = :chosen) desc nulls last, v.created_at desc limit 1"
)
#: How many candidates are read and embedded together.
CHUNK = BATCH
#: Days a recruiter's search and its results are kept (6.2).
SEARCH_DAYS = 30


@dataclass
class IndexSummary:
    candidates: int = 0
    listed: int = 0
    embedded: int = 0
    without_cv: int = 0
    failed: int = 0


@dataclass
class Pending:
    user_id: str
    cv_version_id: str | None
    document: SearchDocument | None
    previous_hash: str | None


class CandidateIndexer:
    def __init__(self, engine: Engine, today: date | None = None) -> None:
        self.engine = engine
        self.today = today

    def candidates(self, requested_only: bool) -> list[str]:
        """Rows to build: those the database asked for, or (daily) every row."""
        where = "s.requested_at is not null" if requested_only else "true"
        with self.engine.connect() as conn:
            rows = conn.execute(
                text(
                    "select s.user_id from public.candidate_search s"
                    " join public.candidates c using (user_id)"
                    f" where c.visible_to_recruiters and c.onboarded_at is not null and {where}"
                    " order by s.requested_at nulls last"
                )
            )
            return [str(r[0]) for r in rows]

    def read(self, user_id: str) -> Pending:
        with self.engine.connect() as conn:
            candidate = dict(
                conn.execute(
                    text(
                        "select user_id, target_roles, countries, experience_level,"
                        " education_level, visa_status, current_location, matching_cv_version_id"
                        " from public.candidates where user_id = :id"
                    ),
                    {"id": user_id},
                )
                .mappings()
                .one()
            )
            cv = (
                conn.execute(
                    text(CV_SQL), {"id": user_id, "chosen": candidate["matching_cv_version_id"]}
                )
                .mappings()
                .first()
            )
            previous = conn.execute(
                text(
                    "select document_hash from public.candidate_search"
                    " where user_id = :id and embedding is not null"
                ),
                {"id": user_id},
            ).scalar()
        if cv is None:
            return Pending(user_id, None, None, previous)
        data = cv["data"] if isinstance(cv["data"], dict) else json.loads(cv["data"])
        today = self.today or datetime.now(UTC).date()
        return Pending(user_id, str(cv["id"]), document_from_rows(candidate, data, today), previous)

    def save(self, pending: Pending, started: datetime, vector: str | None) -> None:
        """Stores one candidate. A request that came in while we worked stays pending."""
        keep_request = (
            "requested_at = case when requested_at <= :started then null else requested_at end"
        )
        doc = pending.document
        with self.engine.begin() as conn:
            if doc is None:
                conn.execute(
                    text(
                        "update public.candidate_search set listed = false, cv_version_id = null,"
                        " headline = null, skills = '{}', languages = '{}',"
                        " years_experience = null, document = null, document_hash = null,"
                        f" embedding = null, last_error = null, indexed_at = now(), {keep_request}"
                        " where user_id = :id"
                    ),
                    {"id": pending.user_id, "started": started},
                )
                return
            conn.execute(
                text(
                    "update public.candidate_search set listed = true, cv_version_id = :cv,"
                    " headline = :headline, skills = :skills, languages = :languages,"
                    " years_experience = :years, document = :document, document_hash = :hash,"
                    " embedding = coalesce(cast(:e as extensions.halfvec), embedding),"
                    f" last_error = null, indexed_at = now(), {keep_request}"
                    " where user_id = :id"
                ),
                {
                    "id": pending.user_id,
                    "cv": pending.cv_version_id,
                    "headline": doc.headline,
                    "skills": doc.skills,
                    "languages": doc.languages,
                    "years": doc.years_experience,
                    "document": doc.text,
                    "hash": doc.hash(),
                    "e": vector,
                    "started": started,
                },
            )

    def record_failure(self, user_id: str) -> None:
        with self.engine.begin() as conn:
            conn.execute(
                text(
                    "update public.candidate_search set last_error = 'indexing failed'"
                    " where user_id = :id"
                ),
                {"id": user_id},
            )

    def run(self, requested_only: bool, budget_s: float = 1200) -> IndexSummary:
        return self.index(self.candidates(requested_only), budget_s)

    def index(self, ids: list[str], budget_s: float = 1200) -> IndexSummary:
        """Builds these candidates' rows, in chunks, within the time budget."""
        summary = IndexSummary()
        started_run = time.monotonic()
        with httpx.Client(timeout=60) as http:
            for i in range(0, len(ids), CHUNK):
                if time.monotonic() - started_run > budget_s:
                    break  # the next run carries on: the requests stay set
                self._chunk(ids[i : i + CHUNK], http, summary)
        return summary

    def _chunk(self, ids: list[str], http: httpx.Client, summary: IndexSummary) -> None:
        started = datetime.now(UTC)
        pending: list[Pending] = []
        for user_id in ids:
            summary.candidates += 1
            try:
                pending.append(self.read(user_id))
            except Exception:  # one candidate must not stop the others; no details logged
                summary.failed += 1
                self.record_failure(user_id)
        # Embed only documents whose text changed since they were last embedded.
        stale = [p for p in pending if p.document and p.document.hash() != p.previous_hash]
        vectors: dict[str, str] = {}
        if stale:
            try:
                embedded = embed([p.document.text for p in stale if p.document], "passage", http)
                vectors = {p.user_id: to_pgvector(v) for p, v in zip(stale, embedded, strict=True)}
            except EmbeddingError:
                for p in stale:
                    summary.failed += 1
                    self.record_failure(p.user_id)
                pending = [p for p in pending if p not in stale]
            time.sleep(REQUEST_GAP)
        for p in pending:
            try:
                self.save(p, started, vectors.get(p.user_id))
            except Exception:
                summary.failed += 1
                self.record_failure(p.user_id)
                continue
            if p.document is None:
                summary.without_cv += 1
            else:
                summary.listed += 1
                summary.embedded += p.user_id in vectors

    def forget_old_searches(self, days: int = SEARCH_DAYS) -> int:
        """Deletes recruiters' searches older than `days` with their results
        (6.2: kept 30 days). Returns how many."""
        with self.engine.begin() as conn:
            result = conn.execute(
                text(
                    "delete from public.candidate_searches"
                    " where created_at < now() - make_interval(days => :days)"
                ),
                {"days": days},
            )
        return int(result.rowcount or 0)

    def counts(self) -> dict[str, int]:
        """Index totals for the workflow log (counts only: the logs are public)."""
        with self.engine.connect() as conn:
            row = (
                conn.execute(
                    text(
                        "select count(*) filter (where listed) as listed,"
                        " count(*) filter (where requested_at is not null) as waiting,"
                        " count(*) filter (where not listed and indexed_at is not null"
                        " and requested_at is null) as without_cv"
                        " from public.candidate_search"
                    )
                )
                .mappings()
                .one()
            )
        return {k: int(v) for k, v in row.items()}

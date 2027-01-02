"""Embedding texts in batches, for matching and search (chunk 3.7, ADR 0011).

The model is chosen in config/models.yaml (`embeddings:`) and the vectors are
stored as `halfvec(768)`. Jobs are embedded as passages, candidate profiles as
queries.

    embed_jobs(engine)   # active jobs without an embedding, within a time budget

A job remembers the model that embedded it. When the model in models.yaml
changes, every job counts as not embedded yet, so the next runs of the jobs
workflow embed them all again. Needs the key of the embedding provider.
Requests are spaced out and 429s are retried.
"""

import time
from collections.abc import Sequence

import httpx
from sqlalchemy import Engine, text

from ..embeddings import (
    InputType,
    build_request,
    embedding_key,
    embedding_settings,
    key_name,
    read_vectors,
)

#: Texts per request, and seconds between requests (about 40 a minute).
BATCH = 50
REQUEST_GAP = 1.6
#: Characters of description that go into a job's embedding.
DESCRIPTION_CHARS = 1500
#: Tries per request; a timeout already took a minute, so it gets fewer.
ATTEMPTS = 4
TIMEOUT_ATTEMPTS = 2


class EmbeddingError(RuntimeError):
    pass


class EmbeddingUnavailable(EmbeddingError):
    """The service is down or busy, whatever the text: trying other texts won't help."""


def embed(
    texts: Sequence[str],
    input_type: InputType,
    http: httpx.Client | None = None,
    api_key: str | None = None,
    titles: Sequence[str | None] | None = None,
) -> list[list[float]]:
    """Embeddings for `texts`, in order. Raises EmbeddingError (without the key),
    or EmbeddingUnavailable when the service itself is down."""
    key = api_key or embedding_key()
    if not key:
        raise EmbeddingError(f"{key_name()} is not set")
    request = build_request(texts, input_type, key, titles)
    client = http or httpx.Client(timeout=60)
    unreachable = 0
    try:
        for attempt in range(ATTEMPTS):
            try:
                response = client.post(request.url, headers=request.headers, json=request.json)
            except httpx.TransportError as error:  # timeouts, dropped connections
                unreachable += 1
                if unreachable >= TIMEOUT_ATTEMPTS:
                    raise EmbeddingUnavailable(
                        f"embedding service unreachable ({type(error).__name__})"
                    ) from None
                time.sleep(10)
                continue
            if response.status_code == 429 or response.status_code >= 500:
                time.sleep(10 * (attempt + 1))
                continue
            # NVIDIA answers 400 "DEGRADED function cannot be invoked" while a
            # model is down on their side: nothing is wrong with the request.
            if response.status_code == 400 and "DEGRADED" in response.text:
                raise EmbeddingUnavailable("the embedding model is down at the provider (DEGRADED)")
            if response.status_code != 200:
                raise EmbeddingError(f"embedding request failed: HTTP {response.status_code}")
            try:
                return read_vectors(response.json(), len(texts))
            except ValueError as error:
                raise EmbeddingError(str(error)) from None
        raise EmbeddingUnavailable("embedding service busy (retries used up)")
    finally:
        if http is None:
            client.close()


def to_pgvector(values: Sequence[float]) -> str:
    """The text form pgvector reads: '[0.1,0.2,...]'."""
    return "[" + ",".join(f"{v:.6g}" for v in values) + "]"


def job_text(row: dict) -> str:
    """A job without its title, which the provider gets separately."""
    parts = [
        row.get("company"),
        row.get("location"),
        (row.get("field") or "").replace("_", " "),
        (row.get("description") or "")[:DESCRIPTION_CHARS],
    ]
    return "\n".join(p for p in parts if p)


def embed_jobs(engine: Engine, budget_s: float = 1200, limit: int = 20_000) -> int:
    """Embeds visible jobs that have no embedding from the current model yet,
    newest first. Returns how many.
    Stops at once when the service is down; finished batches are already saved."""
    model = embedding_settings().model
    with engine.connect() as conn:
        rows = [
            dict(r)
            for r in conn.execute(
                text(
                    "select id, title, company, location, field, left(description, :chars)"
                    " as description from public.jobs where status = 'active'"
                    " and duplicate_of is null"
                    " and (embedding is null or embedding_model is distinct from :model)"
                    " order by first_seen_at desc limit :limit"
                ),
                {"chars": DESCRIPTION_CHARS, "limit": limit, "model": model},
            ).mappings()
        ]
    done = 0
    failed_batches = 0
    started = time.monotonic()
    with httpx.Client(timeout=60) as http:
        for i in range(0, len(rows), BATCH):
            if time.monotonic() - started > budget_s:
                break  # the next run carries on
            batch = rows[i : i + BATCH]
            pairs = _embed_batch(batch, http)
            if not pairs:
                failed_batches += 1
                if failed_batches >= 5:
                    raise EmbeddingError("embedding keeps failing; stopped")
                continue
            failed_batches = 0
            with engine.begin() as conn:
                conn.execute(
                    text(
                        "update public.jobs set embedding = cast(:e as extensions.halfvec),"
                        " embedding_model = :model where id = :id"
                    ),
                    [{"id": r["id"], "e": to_pgvector(v), "model": model} for r, v in pairs],
                )
            done += len(pairs)
            time.sleep(REQUEST_GAP)
    return done


def _embed_batch(batch: list[dict], http: httpx.Client) -> list[tuple[dict, list[float]]]:
    """Embeds a batch; if the service rejects it, retries once, then job by job
    (a job it still rejects is skipped and tried again next run). An outage isn't
    a rejection: EmbeddingUnavailable goes to the caller."""
    texts = [job_text(r) for r in batch]
    titles = [r.get("title") for r in batch]
    for _ in range(2):
        try:
            return list(zip(batch, embed(texts, "passage", http, titles=titles), strict=True))
        except EmbeddingUnavailable:
            raise
        except EmbeddingError:
            time.sleep(REQUEST_GAP * 3)
    pairs = []
    for row, text_, title in zip(batch, texts, titles, strict=True):
        try:
            pairs.append((row, embed([text_], "passage", http, titles=[title])[0]))
        except EmbeddingUnavailable:
            if not pairs:
                raise
            break  # keep what worked; the next batch reports the outage
        except EmbeddingError:
            pass
        time.sleep(REQUEST_GAP)
    return pairs

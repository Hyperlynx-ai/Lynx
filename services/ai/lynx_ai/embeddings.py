"""Text embeddings, for any provider (policy AI-01).

Which model makes them is chosen in config/models.yaml (`embeddings:`), like
every other model. This module knows how each kind of provider wants to be
asked; jobs/embed.py (batches) and search/query.py (one search) send the
requests.

- "google:<model>": Google's own API (gemini-embedding-2 and its successors:
  a query and a document are told apart by how the text starts);
- "compat:<provider>/<model>": an OpenAI-compatible /embeddings endpoint
  declared under `providers:`.

Vectors of different models can't be compared, so what is stored remembers its
model: jobs in `embedding_model`, profiles and CVs in their hash.
"""

import os
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Literal

from .registry import COMPAT_PREFIX, EmbeddingSettings, get_registry

InputType = Literal["query", "passage"]

GOOGLE_PREFIX = "google:"
GOOGLE_URL = "https://generativelanguage.googleapis.com/v1beta/models"
GOOGLE_KEY = "GOOGLE_API_KEY"


@dataclass(frozen=True)
class EmbeddingRequest:
    url: str
    headers: dict[str, str]
    json: dict[str, Any]


def embedding_settings() -> EmbeddingSettings:
    return get_registry().embeddings


def key_name(settings: EmbeddingSettings | None = None) -> str:
    """The environment variable that holds the embedding provider's API key."""
    model = (settings or embedding_settings()).model
    if model.startswith(GOOGLE_PREFIX):
        return GOOGLE_KEY
    return get_registry().provider_of(model).api_key_env


def embedding_key(environ: Mapping[str, str] = os.environ) -> str | None:
    return environ.get(key_name()) or None


def build_request(
    texts: Sequence[str],
    input_type: InputType,
    api_key: str,
    titles: Sequence[str | None] | None = None,
) -> EmbeddingRequest:
    """The HTTP request that embeds `texts`. `titles` go with passages; a
    provider that has no place for them gets the text alone."""
    settings = embedding_settings()
    if settings.model.startswith(GOOGLE_PREFIX):
        return _google_request(settings, texts, input_type, api_key, titles)
    return _compat_request(settings, texts, input_type, api_key)


def _google_request(
    settings: EmbeddingSettings,
    texts: Sequence[str],
    input_type: InputType,
    api_key: str,
    titles: Sequence[str | None] | None,
) -> EmbeddingRequest:
    model = settings.model.removeprefix(GOOGLE_PREFIX)
    if input_type == "query":
        contents = [f"task: search result | query: {t}" for t in texts]
    else:
        names = titles or [None] * len(texts)
        contents = [
            f"title: {name or 'none'} | text: {t}" for name, t in zip(names, texts, strict=True)
        ]
    return EmbeddingRequest(
        url=f"{GOOGLE_URL}/{model}:batchEmbedContents",
        # In a header, not in the address: addresses end up in logs.
        headers={"x-goog-api-key": api_key},
        json={
            "requests": [
                {
                    "model": f"models/{model}",
                    "content": {"parts": [{"text": content}]},
                    "outputDimensionality": settings.dimensions,
                }
                for content in contents
            ]
        },
    )


def _compat_request(
    settings: EmbeddingSettings, texts: Sequence[str], input_type: InputType, api_key: str
) -> EmbeddingRequest:
    provider = get_registry().provider_of(settings.model)
    body: dict[str, Any] = {
        "model": settings.model.removeprefix(COMPAT_PREFIX).partition("/")[2],
        "input": list(texts),
        "dimensions": settings.dimensions,
        "encoding_format": "float",
    }
    if provider.name == "nvidia":  # NVIDIA's additions; other endpoints may refuse them
        body |= {"input_type": input_type, "truncate": "END"}
    return EmbeddingRequest(
        url=f"{provider.base_url.rstrip('/')}/embeddings",
        headers={"Authorization": f"Bearer {api_key}"},
        json=body,
    )


def read_vectors(body: Any, expected: int) -> list[list[float]]:
    """The vectors in a provider's answer, in the order of the texts. Raises
    ValueError when they aren't what was asked for."""
    try:
        if "embeddings" in body:  # Google
            vectors = [e["values"] for e in body["embeddings"]]
        else:
            vectors = [e["embedding"] for e in sorted(body["data"], key=lambda d: d["index"])]
    except (KeyError, TypeError) as error:
        raise ValueError("unexpected answer from the embedding provider") from error
    dimensions = embedding_settings().dimensions
    if len(vectors) != expected or any(len(v) != dimensions for v in vectors):
        raise ValueError("the embedding provider returned the wrong number of values")
    return vectors


def similarity_score(similarity: float) -> float:
    """How close a cosine similarity is, from 0 (unrelated) to 1 (a clear
    match), on the scale of the configured model."""
    settings = embedding_settings()
    span = settings.similar - settings.unrelated
    return min(1.0, max(0.0, (similarity - settings.unrelated) / span))

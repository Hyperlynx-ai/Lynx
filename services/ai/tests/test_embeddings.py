"""Embedding requests for each kind of provider, and the similarity scale."""

import pytest

from lynx_ai import embeddings
from lynx_ai.registry import CompatProvider, EmbeddingSettings, ModelRegistry


def use(monkeypatch: pytest.MonkeyPatch, model: str, dimensions: int = 768) -> None:
    registry = ModelRegistry(
        tasks={},
        providers={
            "nvidia": CompatProvider("nvidia", "https://nvidia.test/v1", "NVIDIA_API_KEY"),
            "other": CompatProvider("other", "https://other.test/v1/", "OTHER_KEY"),
        },
        embedding=EmbeddingSettings(model, dimensions, unrelated=0.5, similar=0.7),
    )
    monkeypatch.setattr(embeddings, "get_registry", lambda: registry)


def test_google_gets_queries_and_titled_documents(monkeypatch: pytest.MonkeyPatch) -> None:
    use(monkeypatch, "google:some-embedding")
    query = embeddings.build_request(["nurse"], "query", "secret")
    assert query.url.endswith("/models/some-embedding:batchEmbedContents")
    assert "secret" not in query.url and query.headers == {"x-goog-api-key": "secret"}
    assert query.json["requests"] == [
        {
            "model": "models/some-embedding",
            "content": {"parts": [{"text": "task: search result | query: nurse"}]},
            "outputDimensionality": 768,
        }
    ]
    jobs = embeddings.build_request(["Ward work", "Sales"], "passage", "k", titles=["Nurse", None])
    assert [r["content"]["parts"][0]["text"] for r in jobs.json["requests"]] == [
        "title: Nurse | text: Ward work",
        "title: none | text: Sales",
    ]
    assert embeddings.key_name() == "GOOGLE_API_KEY"


def test_an_openai_compatible_provider_is_a_change_of_settings(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    use(monkeypatch, "compat:other/embed-large")
    request = embeddings.build_request(["a"], "query", "k")
    assert request.url == "https://other.test/v1/embeddings"
    assert request.headers == {"Authorization": "Bearer k"}
    assert request.json == {
        "model": "embed-large",
        "input": ["a"],
        "dimensions": 768,
        "encoding_format": "float",
    }
    assert embeddings.embedding_key({"OTHER_KEY": "k"}) == "k"
    assert embeddings.embedding_key({"GOOGLE_API_KEY": "k"}) is None

    use(monkeypatch, "compat:nvidia/nvidia/embed-1b")
    body = embeddings.build_request(["a"], "passage", "k").json
    assert body["model"] == "nvidia/embed-1b" and body["input_type"] == "passage"


def test_vectors_are_read_in_order_and_checked(monkeypatch: pytest.MonkeyPatch) -> None:
    use(monkeypatch, "google:e", dimensions=2)
    google = {"embeddings": [{"values": [1, 2]}, {"values": [3, 4]}]}
    assert embeddings.read_vectors(google, 2) == [[1, 2], [3, 4]]
    openai = {"data": [{"index": 1, "embedding": [3, 4]}, {"index": 0, "embedding": [1, 2]}]}
    assert embeddings.read_vectors(openai, 2) == [[1, 2], [3, 4]]
    for answer, expected in [(google, 3), ({"embeddings": [{"values": [1]}]}, 1), ({}, 1)]:
        with pytest.raises(ValueError):
            embeddings.read_vectors(answer, expected)


def test_similarity_is_read_on_the_models_own_scale(monkeypatch: pytest.MonkeyPatch) -> None:
    use(monkeypatch, "google:e")
    scores = [embeddings.similarity_score(s) for s in (0.3, 0.5, 0.6, 0.7, 0.9)]
    assert scores == pytest.approx([0, 0, 0.5, 1, 1])

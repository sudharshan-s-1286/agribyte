"""Regression tests for chatbot integration audit fixes (all external APIs mocked).

Covers: app startup without embedding-model load, empty-vector-store retrieval
skipping embedding, serialized/singleton embedding under concurrency, and
internal-key authentication on POST /api/v1/chatbot/ask.
"""

import sys
import threading
import time
import types
from pathlib import Path

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.services.chunking_service import TextChunkingService
from app.services.embedding_service import (
    EmbeddingService,
    _SHARED_MODELS,
    clear_shared_embedding_models,
)
from app.services.ingestion_service import DocumentIngestionService
from app.services.llm_service import UnconfiguredLLMProvider
from app.services.rag_service import RAGService
from app.services.retrieval_service import RetrievalService
from app.services.vector_store_service import VectorStoreService


class FakeEmbeddingModel:
    """Deterministic embedding model avoiding real model downloads."""

    def encode(self, texts, batch_size=4, normalize_embeddings=True, show_progress_bar=False):
        return [[1.0, 0.0, 0.0] for _ in texts]


def _settings(tmp_path: Path, **overrides) -> Settings:
    values = {
        "_env_file": None,
        "internal_api_key": "repro-secret",
        "chroma_persist_directory": str(tmp_path / "chroma"),
    }
    values.update(overrides)
    return Settings(**values)


def _build_rag_service(settings: Settings) -> RAGService:
    embedder = EmbeddingService(model=FakeEmbeddingModel(), settings=settings)
    store = VectorStoreService(settings=settings)
    retrieval = RetrievalService(
        embedding_service=embedder, vector_store_service=store, settings=settings
    )
    return RAGService(
        ingestion_service=DocumentIngestionService(settings=settings),
        chunking_service=TextChunkingService(settings=settings),
        embedding_service=embedder,
        vector_store_service=store,
        retrieval_service=retrieval,
        llm_provider=UnconfiguredLLMProvider(),
        settings=settings,
    )


def test_create_app_does_not_load_embedding_model(tmp_path: Path) -> None:
    """Startup must not load embedding weights; health stays public and cheap."""
    clear_shared_embedding_models()
    app = create_app(_settings(tmp_path))
    assert _SHARED_MODELS == {}
    client = TestClient(app)
    assert client.get("/health").status_code == 200


def test_empty_vector_store_retrieval_skips_embedding(tmp_path: Path) -> None:
    """Retrieval against an empty store must not load or call the embedding model."""
    load_calls: list[tuple[str, str]] = []

    def counting_loader(model_name: str, device: str) -> FakeEmbeddingModel:
        load_calls.append((model_name, device))
        return FakeEmbeddingModel()

    settings = _settings(tmp_path)
    embedder = EmbeddingService(model_loader=counting_loader, settings=settings)
    store = VectorStoreService(settings=settings)
    retrieval = RetrievalService(
        embedding_service=embedder, vector_store_service=store, settings=settings
    )

    result = retrieval.retrieve("What is the weaving workflow?")
    assert result.chunks == []
    assert load_calls == []


def test_concurrent_embeds_are_serialized(tmp_path: Path) -> None:
    """Concurrent encodes on a shared model must never overlap (peak-memory guard)."""
    state = {"cur": 0, "max": 0}
    lock = threading.Lock()

    class SlowModel:
        def encode(self, texts, batch_size=4, normalize_embeddings=True, show_progress_bar=False):
            with lock:
                state["cur"] += 1
                state["max"] = max(state["max"], state["cur"])
            time.sleep(0.05)
            with lock:
                state["cur"] -= 1
            return [[0.5, 0.5] for _ in texts]

    service = EmbeddingService(model=SlowModel(), settings=_settings(tmp_path))
    threads = [
        threading.Thread(target=service.embed_query, args=(f"q{i}",)) for i in range(4)
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert state["max"] == 1


def test_concurrent_first_load_creates_single_shared_model(tmp_path: Path, monkeypatch) -> None:
    """Concurrent first use across service instances loads the singleton model once."""
    constructions: list[str] = []

    class FakeSentenceTransformer:
        def __init__(self, model_name: str, device: str = "cpu") -> None:
            constructions.append(model_name)
            time.sleep(0.05)

        def encode(self, texts, batch_size=4, normalize_embeddings=True, show_progress_bar=False):
            return [[0.5, 0.5] for _ in texts]

    fake_module = types.ModuleType("sentence_transformers")
    fake_module.SentenceTransformer = FakeSentenceTransformer  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "sentence_transformers", fake_module)

    clear_shared_embedding_models()
    try:
        settings = _settings(tmp_path)
        svc1 = EmbeddingService(settings=settings)
        svc2 = EmbeddingService(settings=settings)
        assert constructions == []

        threads = [
            threading.Thread(target=svc1.embed_query, args=("first",)),
            threading.Thread(target=svc2.embed_query, args=("second",)),
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        assert len(constructions) == 1
    finally:
        clear_shared_embedding_models()


def test_chatbot_ask_requires_internal_api_key(tmp_path: Path) -> None:
    """POST /ask must reject missing/wrong keys and accept only X-Internal-API-Key."""
    settings = _settings(tmp_path)
    app = create_app(settings)
    app.state.rag_service = _build_rag_service(settings)
    client = TestClient(app)
    payload = {"question": "What is the workflow?"}

    assert client.post("/api/v1/chatbot/ask", json=payload).status_code == 401
    assert (
        client.post(
            "/api/v1/chatbot/ask",
            json=payload,
            headers={"X-Internal-API-Key": "wrong-key"},
        ).status_code
        == 403
    )
    # The legacy inventory/internal header name must not authorize chatbot calls.
    assert (
        client.post(
            "/api/v1/chatbot/ask",
            json=payload,
            headers={"X-Internal-Key": "repro-secret"},
        ).status_code
        == 401
    )

    ok = client.post(
        "/api/v1/chatbot/ask",
        json=payload,
        headers={"X-Internal-API-Key": "repro-secret"},
    )
    assert ok.status_code == 200
    data = ok.json()
    assert set(data) >= {"question", "answer", "answered", "sources", "retrieval", "route_type"}
    assert client.get("/health").status_code == 200


def test_chatbot_ask_refuses_when_internal_key_unconfigured(tmp_path: Path) -> None:
    """With no internal key configured on the AI service, /ask must refuse (503)."""
    settings = _settings(tmp_path, internal_api_key="")
    app = create_app(settings)
    app.state.rag_service = _build_rag_service(settings)
    client = TestClient(app)

    resp = client.post(
        "/api/v1/chatbot/ask",
        json={"question": "What is the workflow?"},
        headers={"X-Internal-API-Key": "anything"},
    )
    assert resp.status_code == 503

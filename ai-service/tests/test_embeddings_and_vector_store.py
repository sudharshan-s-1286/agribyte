"""Unit tests for EmbeddingService, VectorStoreService, and RetrievalService."""

from pathlib import Path

import pytest

from app.services.chunking_service import DocumentChunk
from app.services.embedding_service import EmbeddingModelError, EmbeddingService
from app.services.retrieval_service import RetrievalService
from app.services.vector_store_service import VectorStoreService


class FakeSentenceTransformer:
    """Deterministic local fake embedding model avoiding network downloads."""

    def __init__(self) -> None:
        self.calls: list[list[str]] = []

    def encode(
        self,
        texts: list[str],
        batch_size: int = 32,
        normalize_embeddings: bool = True,
        show_progress_bar: bool = False,
    ) -> list[list[float]]:
        self.calls.append(list(texts))
        vectors: list[list[float]] = []
        for text in texts:
            lowered = text.lower()
            if "weaving" in lowered or "loom" in lowered:
                vectors.append([1.0, 0.0, 0.0, 0.0])
            elif "dyeing" in lowered or "color" in lowered:
                vectors.append([0.0, 1.0, 0.0, 0.0])
            elif "safety" in lowered:
                vectors.append([0.0, 0.0, 1.0, 0.0])
            else:
                vectors.append([0.0, 0.0, 0.0, 1.0])
        return vectors


def test_embedding_service_prefixes_and_lazy_loading() -> None:
    """EmbeddingService must lazily load model and apply E5 query/passage prefixes."""
    fake_model = FakeSentenceTransformer()
    load_count = 0

    def fake_loader(model_name: str, device: str) -> FakeSentenceTransformer:
        nonlocal load_count
        load_count += 1
        assert model_name == "intfloat/multilingual-e5-small"
        assert device == "cpu"
        return fake_model

    service = EmbeddingService(model_loader=fake_loader)
    assert load_count == 0

    passage_vecs = service.embed_passages(["Weaving workflow", "passage: Already prefixed"])
    assert load_count == 1
    assert len(passage_vecs) == 2
    assert fake_model.calls[0] == [
        "passage: Weaving workflow",
        "passage: Already prefixed",
    ]

    query_vec = service.embed_query("What is the weaving process?")
    assert load_count == 1
    assert query_vec == [1.0, 0.0, 0.0, 0.0]
    assert fake_model.calls[1] == ["query: What is the weaving process?"]


def test_embedding_service_handles_load_failure_and_empty_inputs() -> None:
    """Model load failure must raise EmbeddingModelError clearly."""

    def failing_loader(model_name: str, device: str) -> None:
        raise OSError("offline cache missing")

    service = EmbeddingService(model_loader=failing_loader)
    with pytest.raises(EmbeddingModelError, match="intfloat/multilingual-e5-small"):
        service.embed_query("weaving workflow")

    with pytest.raises(ValueError, match="empty"):
        service.embed_query("   ")


def test_vector_store_persistence_deduplication_and_filtering(tmp_path: Path) -> None:
    """ChromaDB store must persist across restarts, prevent duplicates, and filter metadata."""
    chroma_dir = str(tmp_path / "chroma_db")
    fake_model = FakeSentenceTransformer()
    embedder = EmbeddingService(model=fake_model)

    store_1 = VectorStoreService(
        persist_directory=chroma_dir,
        collection_name="test_docs",
    )

    chunks_a = [
        DocumentChunk(
            chunk_id="doc_a_chunk_00000",
            document_id="doc_a",
            chunk_index=0,
            text="Loom weaving requires inspecting warp tension before starting.",
            source="weaving_sop.pdf",
            file_type="pdf",
            page_number=2,
        ),
        DocumentChunk(
            chunk_id="doc_a_chunk_00001",
            document_id="doc_a",
            chunk_index=1,
            text="Worker safety requires ear protection inside the factory.",
            source="weaving_sop.pdf",
            file_type="pdf",
            page_number=3,
        ),
    ]
    chunks_b = [
        DocumentChunk(
            chunk_id="doc_b_chunk_00000",
            document_id="doc_b",
            chunk_index=0,
            text="Natural indigo dyeing bath temperature must stay at 45C.",
            source="dyeing_guide.txt",
            file_type="txt",
            page_number=None,
        )
    ]

    assert store_1.add_chunks(chunks_a, embedder.embed_passages([c.text for c in chunks_a])) == 2
    assert store_1.add_chunks(chunks_b, embedder.embed_passages([c.text for c in chunks_b])) == 1
    # Duplicate ingestion of doc_a should insert 0 chunks
    assert store_1.add_chunks(chunks_a, embedder.embed_passages([c.text for c in chunks_a])) == 0

    # Simulate application restart with a fresh VectorStoreService on the same directory
    store_2 = VectorStoreService(
        persist_directory=chroma_dir,
        collection_name="test_docs",
    )
    assert store_2.count() == 3
    summaries = store_2.list_documents()
    assert [s.filename for s in summaries] == ["dyeing_guide.txt", "weaving_sop.pdf"]

    retrieval = RetrievalService(embedding_service=embedder, vector_store_service=store_2)
    result = retrieval.retrieve("What is the loom weaving check?", top_k=2, max_distance=0.5)
    assert len(result.chunks) == 1
    assert result.chunks[0].source == "weaving_sop.pdf"
    assert result.chunks[0].page_number == 2
    assert result.chunks[0].similarity is not None and result.chunks[0].similarity > 0.9

    filtered = retrieval.retrieve(
        "What is the loom weaving check?",
        top_k=2,
        max_distance=2.0,
        source="dyeing_guide.txt",
    )
    assert all(chunk.source == "dyeing_guide.txt" for chunk in filtered.chunks)
    assert filtered.filters_applied == {"source": "dyeing_guide.txt"}


def test_retrieval_handles_empty_collection_and_no_relevant_matches(tmp_path: Path) -> None:
    """Empty store or high-distance matches should return empty chunks gracefully."""
    embedder = EmbeddingService(model=FakeSentenceTransformer())
    store = VectorStoreService(
        persist_directory=str(tmp_path / "empty_chroma"),
        collection_name="empty_docs",
    )
    retrieval = RetrievalService(embedding_service=embedder, vector_store_service=store)

    empty_res = retrieval.retrieve("What is the weaving workflow?", top_k=3)
    assert empty_res.chunks == []

    chunk = DocumentChunk(
        chunk_id="doc_x_chunk_00000",
        document_id="doc_x",
        chunk_index=0,
        text="Natural indigo dyeing bath guide.",
        source="dyeing.txt",
        file_type="txt",
        page_number=None,
    )
    store.add_chunks([chunk], embedder.embed_passages([chunk.text]))

    unrelated = retrieval.retrieve("What is the weaving workflow?", top_k=3, max_distance=0.4)
    assert unrelated.chunks == []


def test_embedding_service_singleton_lazy_loading_and_batch_size_four(monkeypatch) -> None:
    """Default embedding batch size is 4 and the model is loaded once lazily as a singleton."""
    from app.config import Settings
    from app.services.embedding_service import (
        EmbeddingModelError,
        EmbeddingService,
        clear_shared_embedding_models,
    )

    clear_shared_embedding_models()
    settings = Settings(_env_file=None)
    assert settings.embedding_batch_size == 4

    load_calls = []
    encode_batch_lengths = []

    class FakeSentenceTransformer:
        def __init__(self, model_name: str, device: str = "cpu") -> None:
            load_calls.append((model_name, device))

        def encode(self, texts, batch_size: int = 4, normalize_embeddings: bool = True, show_progress_bar: bool = False):
            encode_batch_lengths.append(len(texts))
            return [[0.5, 0.5] for _ in texts]

    import sentence_transformers

    monkeypatch.setattr(sentence_transformers, "SentenceTransformer", FakeSentenceTransformer)

    svc1 = EmbeddingService(settings=settings)
    svc2 = EmbeddingService(settings=settings)
    # Lazy: not loaded on __init__
    assert load_calls == []

    vectors = svc1.embed_passages([f"chunk {i}" for i in range(6)])
    assert len(vectors) == 6
    assert encode_batch_lengths == [4, 2]
    assert len(load_calls) == 1

    # Second service reuses the singleton without reloading
    q_vec = svc2.embed_query("test query")
    assert q_vec == [0.5, 0.5]
    assert len(load_calls) == 1

    # MemoryError during encoding is converted cleanly to EmbeddingModelError
    class OomModel:
        def encode(self, *args, **kwargs):
            raise MemoryError("simulated OOM")

    oom_svc = EmbeddingService(model=OomModel(), settings=settings)
    try:
        oom_svc.embed_query("oom query")
        raise AssertionError("Expected EmbeddingModelError on MemoryError")
    except EmbeddingModelError as exc:
        assert "Out of memory" in str(exc)
    finally:
        clear_shared_embedding_models()

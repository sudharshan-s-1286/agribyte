"""Semantic retrieval service over persistent vector storage."""

from dataclasses import dataclass

from app.config import Settings, get_settings
from app.services.embedding_service import EmbeddingService
from app.services.vector_store_service import VectorStoreService


@dataclass(frozen=True)
class RetrievedChunk:
    """Retrieved document chunk with source metadata and similarity metrics."""

    chunk_id: str
    document_id: str
    text: str
    source: str
    page_number: int | None
    distance: float | None
    similarity: float | None


@dataclass(frozen=True)
class RetrievalResult:
    """Structured outcome of a semantic retrieval query."""

    query: str
    top_k: int
    chunks: list[RetrievedChunk]
    filters_applied: dict[str, str]


class RetrievalService:
    """Retrieves relevant document chunks for a natural-language question."""

    def __init__(
        self,
        embedding_service: EmbeddingService,
        vector_store_service: VectorStoreService,
        settings: Settings | None = None,
    ) -> None:
        self._embedding_service = embedding_service
        self._vector_store_service = vector_store_service
        self._settings = settings or get_settings()

    def retrieve(
        self,
        question: str,
        top_k: int | None = None,
        max_distance: float | None = None,
        source: str | None = None,
        document_id: str | None = None,
    ) -> RetrievalResult:
        """Retrieve the most relevant document chunks for a user question."""
        cleaned_question = (question or "").strip()
        if not cleaned_question:
            raise ValueError("Question must not be empty.")

        resolved_top_k = top_k if top_k is not None else self._settings.retrieval_top_k
        resolved_max_distance = (
            max_distance
            if max_distance is not None
            else self._settings.retrieval_max_distance
        )

        filters: dict[str, str] = {}
        if source and source.strip():
            filters["source"] = source.strip()
        if document_id and document_id.strip():
            filters["document_id"] = document_id.strip()

        where: dict[str, object] | None = None
        if len(filters) == 1:
            where = dict(filters)
        elif len(filters) > 1:
            where = {"$and": [{k: v} for k, v in filters.items()]}

        if self._vector_store_service.count() == 0:
            return RetrievalResult(
                query=cleaned_question,
                top_k=resolved_top_k,
                chunks=[],
                filters_applied=filters,
            )

        query_embedding = self._embedding_service.embed_query(cleaned_question)
        raw_matches = self._vector_store_service.query(
            query_embedding=query_embedding,
            top_k=resolved_top_k,
            where=where,
        )

        relevant_chunks: list[RetrievedChunk] = []
        for match in raw_matches:
            if (
                match.distance is not None
                and resolved_max_distance is not None
                and match.distance > resolved_max_distance
            ):
                continue
            similarity = (
                round(max(0.0, min(1.0, 1.0 - match.distance)), 4)
                if match.distance is not None
                else None
            )
            relevant_chunks.append(
                RetrievedChunk(
                    chunk_id=match.chunk_id,
                    document_id=match.document_id,
                    text=match.text,
                    source=match.source,
                    page_number=match.page_number,
                    distance=round(match.distance, 4)
                    if match.distance is not None
                    else None,
                    similarity=similarity,
                )
            )

        return RetrievalResult(
            query=cleaned_question,
            top_k=resolved_top_k,
            chunks=relevant_chunks,
            filters_applied=filters,
        )

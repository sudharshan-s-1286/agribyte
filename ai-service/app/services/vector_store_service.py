"""ChromaDB persistent local vector database service."""

from dataclasses import dataclass
from pathlib import Path
import threading
from typing import Any

from app.config import Settings, get_settings
from app.services.chunking_service import DocumentChunk

_SAFE_METADATA_KEYS = frozenset(
    {"document_id", "chunk_id", "chunk_index", "source", "file_type", "page_number"}
)


class VectorStoreError(RuntimeError):
    """Raised when ChromaDB storage or query operations fail."""


@dataclass(frozen=True)
class VectorMatch:
    """Single vector search match returned from ChromaDB."""

    chunk_id: str
    document_id: str
    text: str
    source: str
    page_number: int | None
    distance: float | None


@dataclass(frozen=True)
class StoredDocumentSummary:
    """Summary metadata for an ingested document stored in ChromaDB."""

    document_id: str
    filename: str
    file_type: str
    chunk_count: int


class VectorStoreService:
    """Manages persistent ChromaDB storage and metadata-filtered vector retrieval."""

    def __init__(
        self,
        persist_directory: str | None = None,
        collection_name: str | None = None,
        client: Any | None = None,
        settings: Settings | None = None,
    ) -> None:
        app_settings = settings or get_settings()
        self.persist_directory = persist_directory or app_settings.chroma_persist_directory
        self.collection_name = collection_name or app_settings.chroma_collection_name
        self._client = client
        self._collection: Any | None = None
        self._lock = threading.Lock()

    def _get_collection(self) -> Any:
        """Lazily initialize the persistent ChromaDB client and collection."""
        if self._collection is not None:
            return self._collection

        with self._lock:
            if self._collection is None:
                try:
                    if self._client is None:
                        import chromadb
                        from chromadb.config import Settings as ChromaSettings

                        persist_path = Path(self.persist_directory)
                        persist_path.mkdir(parents=True, exist_ok=True)
                        self._client = chromadb.PersistentClient(
                            path=str(persist_path),
                            settings=ChromaSettings(anonymized_telemetry=False),
                        )
                    self._collection = self._client.get_or_create_collection(
                        name=self.collection_name,
                        metadata={"hnsw:space": "cosine"},
                    )
                except Exception as exc:
                    raise VectorStoreError(
                        f"Failed to initialize ChromaDB collection '{self.collection_name}': {exc}"
                    ) from exc
        return self._collection

    @staticmethod
    def _build_safe_metadata(chunk: DocumentChunk) -> dict[str, str | int]:
        """Build sanitized ChromaDB metadata excluding None values and any secrets."""
        metadata: dict[str, str | int] = {
            "document_id": chunk.document_id,
            "chunk_id": chunk.chunk_id,
            "chunk_index": chunk.chunk_index,
            "source": chunk.source,
            "file_type": chunk.file_type,
        }
        if chunk.page_number is not None:
            metadata["page_number"] = chunk.page_number
        return {k: v for k, v in metadata.items() if k in _SAFE_METADATA_KEYS}

    def document_exists(self, document_id: str) -> bool:
        """Return True if at least one chunk for document_id is already stored."""
        collection = self._get_collection()
        try:
            existing = collection.get(
                where={"document_id": document_id},
                limit=1,
                include=[],
            )
            return bool(existing and existing.get("ids"))
        except Exception as exc:
            raise VectorStoreError(
                f"Failed to check existing document '{document_id}': {exc}"
            ) from exc

    def add_chunks(
        self,
        chunks: list[DocumentChunk],
        embeddings: list[list[float]],
    ) -> int:
        """Insert document chunks and embeddings if the document is not already stored."""
        if not chunks:
            return 0
        if len(chunks) != len(embeddings):
            raise ValueError("Number of chunks must match number of embeddings.")

        document_id = chunks[0].document_id
        if self.document_exists(document_id):
            return 0

        collection = self._get_collection()
        try:
            collection.add(
                ids=[chunk.chunk_id for chunk in chunks],
                documents=[chunk.text for chunk in chunks],
                embeddings=embeddings,
                metadatas=[self._build_safe_metadata(chunk) for chunk in chunks],
            )
            return len(chunks)
        except Exception as exc:
            raise VectorStoreError(
                f"Failed to store document chunks in ChromaDB: {exc}"
            ) from exc

    def query(
        self,
        query_embedding: list[float],
        top_k: int = 5,
        where: dict[str, Any] | None = None,
    ) -> list[VectorMatch]:
        """Retrieve top-k matching chunks ordered by vector distance."""
        if top_k <= 0:
            return []

        collection = self._get_collection()
        try:
            total_items = collection.count()
            if total_items == 0:
                return []

            effective_k = min(top_k, total_items)
            query_kwargs: dict[str, Any] = {
                "query_embeddings": [query_embedding],
                "n_results": effective_k,
                "include": ["documents", "metadatas", "distances"],
            }
            if where:
                query_kwargs["where"] = where

            raw = collection.query(**query_kwargs)
        except Exception as exc:
            raise VectorStoreError(f"Failed to query ChromaDB: {exc}") from exc

        ids = (raw.get("ids") or [[]])[0]
        documents = (raw.get("documents") or [[]])[0]
        metadatas = (raw.get("metadatas") or [[]])[0]
        distances = (raw.get("distances") or [[]])[0]

        matches: list[VectorMatch] = []
        for idx, chunk_id in enumerate(ids):
            meta = metadatas[idx] if idx < len(metadatas) and metadatas[idx] else {}
            text = documents[idx] if idx < len(documents) and documents[idx] else ""
            distance = (
                float(distances[idx])
                if idx < len(distances) and distances[idx] is not None
                else None
            )
            raw_page = meta.get("page_number")
            page_number = int(raw_page) if raw_page is not None else None
            matches.append(
                VectorMatch(
                    chunk_id=str(chunk_id),
                    document_id=str(meta.get("document_id", "")),
                    text=str(text),
                    source=str(meta.get("source", "")),
                    page_number=page_number,
                    distance=distance,
                )
            )
        return matches

    def list_documents(self) -> list[StoredDocumentSummary]:
        """List unique documents currently persisted in the vector store."""
        collection = self._get_collection()
        try:
            total = collection.count()
            if total == 0:
                return []
            raw = collection.get(include=["metadatas"])
        except Exception as exc:
            raise VectorStoreError(f"Failed to list stored documents: {exc}") from exc

        grouped: dict[str, dict[str, Any]] = {}
        for meta in raw.get("metadatas") or []:
            if not meta:
                continue
            doc_id = str(meta.get("document_id", ""))
            if not doc_id:
                continue
            if doc_id not in grouped:
                grouped[doc_id] = {
                    "document_id": doc_id,
                    "filename": str(meta.get("source", "")),
                    "file_type": str(meta.get("file_type", "")),
                    "chunk_count": 0,
                }
            grouped[doc_id]["chunk_count"] += 1

        return [
            StoredDocumentSummary(**entry)
            for entry in sorted(grouped.values(), key=lambda item: item["filename"].lower())
        ]

    def count(self) -> int:
        """Return total number of stored chunks."""
        collection = self._get_collection()
        try:
            return int(collection.count())
        except Exception as exc:
            raise VectorStoreError(f"Failed to count ChromaDB items: {exc}") from exc

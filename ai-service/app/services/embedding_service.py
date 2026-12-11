"""Reusable CPU-friendly embedding service using intfloat/multilingual-e5-small."""

from collections.abc import Callable, Sequence
import threading
from typing import Any

from app.config import Settings, get_settings

PASSAGE_PREFIX = "passage: "
QUERY_PREFIX = "query: "


class EmbeddingModelError(RuntimeError):
    """Raised when the embedding model cannot be loaded or fails during inference."""


class EmbeddingService:
    """Generates normalized E5 passage and query embeddings with lazy model loading."""

    def __init__(
        self,
        model_name: str | None = None,
        device: str | None = None,
        batch_size: int | None = None,
        model: Any | None = None,
        model_loader: Callable[[str, str], Any] | None = None,
        settings: Settings | None = None,
    ) -> None:
        app_settings = settings or get_settings()
        self.model_name = model_name or app_settings.embedding_model_name
        self.device = device or app_settings.embedding_device
        self.batch_size = batch_size or app_settings.embedding_batch_size
        self._model: Any | None = model
        self._model_loader = model_loader or self._default_model_loader
        self._lock = threading.Lock()

    @staticmethod
    def _default_model_loader(model_name: str, device: str) -> Any:
        """Load SentenceTransformer lazily on CPU without requiring GPU."""
        try:
            from sentence_transformers import SentenceTransformer

            return SentenceTransformer(model_name, device=device)
        except Exception as exc:
            raise EmbeddingModelError(
                f"Failed to load embedding model '{model_name}' on device '{device}': {exc}"
            ) from exc

    def _get_model(self) -> Any:
        """Return the loaded embedding model, initializing it on first use."""
        if self._model is not None:
            return self._model

        with self._lock:
            if self._model is None:
                try:
                    self._model = self._model_loader(self.model_name, self.device)
                except EmbeddingModelError:
                    raise
                except Exception as exc:
                    raise EmbeddingModelError(
                        f"Failed to load embedding model '{self.model_name}': {exc}"
                    ) from exc
        return self._model

    @staticmethod
    def format_passage(text: str) -> str:
        """Format passage text with the E5 passage prefix."""
        cleaned = (text or "").strip()
        if not cleaned:
            raise ValueError("Cannot embed empty passage text.")
        if cleaned.startswith(PASSAGE_PREFIX):
            return cleaned
        return f"{PASSAGE_PREFIX}{cleaned}"

    @staticmethod
    def format_query(query: str) -> str:
        """Format query text with the E5 query prefix."""
        cleaned = (query or "").strip()
        if not cleaned:
            raise ValueError("Cannot embed an empty query.")
        if cleaned.startswith(QUERY_PREFIX):
            return cleaned
        return f"{QUERY_PREFIX}{cleaned}"

    def embed_passages(self, texts: Sequence[str]) -> list[list[float]]:
        """Generate passage embeddings for document chunks."""
        if not texts:
            return []

        formatted = [self.format_passage(text) for text in texts]
        return self._encode(formatted)

    def embed_query(self, query: str) -> list[float]:
        """Generate a query embedding for semantic search."""
        formatted = self.format_query(query)
        vectors = self._encode([formatted])
        return vectors[0]

    def _encode(self, formatted_texts: list[str]) -> list[list[float]]:
        """Encode formatted texts into float vectors using the loaded model."""
        model = self._get_model()
        try:
            raw_vectors = model.encode(
                formatted_texts,
                batch_size=self.batch_size,
                normalize_embeddings=True,
                show_progress_bar=False,
            )
        except Exception as exc:
            raise EmbeddingModelError(
                f"Failed to generate embeddings with '{self.model_name}': {exc}"
            ) from exc

        if hasattr(raw_vectors, "tolist"):
            raw_vectors = raw_vectors.tolist()

        return [[float(value) for value in vector] for vector in raw_vectors]

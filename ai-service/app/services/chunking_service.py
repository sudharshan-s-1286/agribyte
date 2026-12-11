"""Configurable text chunking service for extracted documents."""

from dataclasses import dataclass

from app.config import Settings, get_settings
from app.services.ingestion_service import ExtractedDocument


@dataclass(frozen=True)
class DocumentChunk:
    """Single text chunk with stable identifiers and source metadata."""

    chunk_id: str
    document_id: str
    chunk_index: int
    text: str
    source: str
    file_type: str
    page_number: int | None = None


class TextChunkingService:
    """Splits extracted document pages into overlapping chunks with metadata."""

    def __init__(
        self,
        chunk_size: int | None = None,
        chunk_overlap: int | None = None,
        settings: Settings | None = None,
    ) -> None:
        app_settings = settings or get_settings()
        resolved_size = chunk_size if chunk_size is not None else app_settings.chunk_size
        resolved_overlap = (
            chunk_overlap if chunk_overlap is not None else app_settings.chunk_overlap
        )

        if resolved_size <= 0:
            raise ValueError("chunk_size must be a positive integer.")
        if resolved_overlap < 0 or resolved_overlap >= resolved_size:
            raise ValueError("chunk_overlap must be >= 0 and strictly less than chunk_size.")

        self.chunk_size = resolved_size
        self.chunk_overlap = resolved_overlap

    def split_text(self, text: str) -> list[str]:
        """Split a block of text into non-empty overlapping chunks."""
        cleaned = (text or "").strip()
        if not cleaned:
            return []

        if len(cleaned) <= self.chunk_size:
            return [cleaned]

        chunks: list[str] = []
        start = 0
        text_length = len(cleaned)

        while start < text_length:
            raw_end = min(start + self.chunk_size, text_length)
            end = raw_end

            if raw_end < text_length:
                split_at = self._find_split_boundary(cleaned, start, raw_end)
                if split_at > start:
                    end = split_at

            segment = cleaned[start:end].strip()
            if segment:
                chunks.append(segment)

            if end >= text_length:
                break

            next_start = max(start + 1, end - self.chunk_overlap)
            while next_start < text_length and cleaned[next_start].isspace():
                next_start += 1
            start = next_start

        return chunks

    @staticmethod
    def _find_split_boundary(text: str, start: int, max_end: int) -> int:
        """Prefer splitting on paragraph, sentence, or whitespace boundaries."""
        min_boundary = start + max(1, (max_end - start) // 2)
        for separator in ("\n\n", "\n", ". ", "? ", "! ", " "):
            idx = text.rfind(separator, min_boundary, max_end)
            if idx != -1:
                return idx + len(separator)
        return max_end

    def chunk_document(self, document: ExtractedDocument) -> list[DocumentChunk]:
        """Chunk an extracted document while preserving filename, page, and stable IDs."""
        document_chunks: list[DocumentChunk] = []
        chunk_index = 0

        for page in document.pages:
            for chunk_text in self.split_text(page.text):
                chunk_id = f"{document.document_id}_chunk_{chunk_index:05d}"
                document_chunks.append(
                    DocumentChunk(
                        chunk_id=chunk_id,
                        document_id=document.document_id,
                        chunk_index=chunk_index,
                        text=chunk_text,
                        source=document.filename,
                        file_type=document.file_type,
                        page_number=page.page_number,
                    )
                )
                chunk_index += 1

        return document_chunks

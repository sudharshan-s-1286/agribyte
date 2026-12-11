"""Document validation and text extraction service for PDF, DOCX, and TXT files."""

from dataclasses import dataclass
import hashlib
from io import BytesIO
from pathlib import Path
import re
from typing import Iterable

from app.config import Settings, get_settings

_CONTROL_CHAR_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


class DocumentIngestionError(Exception):
    """Base exception for document ingestion failures."""


class DocumentValidationError(DocumentIngestionError):
    """Raised when an uploaded file fails extension, size, or emptiness checks."""


class DocumentTooLargeError(DocumentValidationError):
    """Raised when an uploaded file exceeds the configured maximum size."""


class DocumentExtractionError(DocumentIngestionError):
    """Raised when text cannot be safely extracted from a document."""


@dataclass(frozen=True)
class ExtractedPage:
    """Plain text extracted from a single logical page or document body."""

    text: str
    page_number: int | None = None


@dataclass(frozen=True)
class ExtractedDocument:
    """Validated and extracted document representation."""

    document_id: str
    filename: str
    file_type: str
    file_hash: str
    size_bytes: int
    pages: list[ExtractedPage]


def _sanitize_filename(filename: str) -> str:
    """Strip any directory components and validate the filename."""
    cleaned = Path(filename or "").name.strip()
    if not cleaned:
        raise DocumentValidationError("Filename must not be empty.")
    return cleaned


def _sanitize_extracted_text(text: str) -> str:
    """Normalize line endings and remove non-printable control characters."""
    if not text:
        return ""
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    normalized = _CONTROL_CHAR_RE.sub("", normalized)
    return normalized.strip()


class DocumentIngestionService:
    """Validates uploaded files and extracts plain text without executing content."""

    def __init__(
        self,
        allowed_extensions: Iterable[str] | None = None,
        max_file_size_bytes: int | None = None,
        settings: Settings | None = None,
    ) -> None:
        app_settings = settings or get_settings()
        exts = allowed_extensions or app_settings.allowed_document_extensions
        self.allowed_extensions: tuple[str, ...] = tuple(
            ext.lower() if ext.startswith(".") else f".{ext.lower()}"
            for ext in exts
        )
        self.max_file_size_bytes: int = (
            max_file_size_bytes
            if max_file_size_bytes is not None
            else app_settings.max_upload_file_size_bytes
        )

    def ingest_bytes(self, filename: str, content: bytes) -> ExtractedDocument:
        """Validate raw document bytes and extract text page by page where possible."""
        safe_filename = _sanitize_filename(filename)
        extension = Path(safe_filename).suffix.lower()

        if not extension or extension not in self.allowed_extensions:
            allowed_display = ", ".join(self.allowed_extensions)
            raise DocumentValidationError(
                f"Unsupported file extension '{extension or 'none'}'. "
                f"Allowed extensions: {allowed_display}."
            )

        if not content:
            raise DocumentValidationError("Uploaded document is empty.")

        size_bytes = len(content)
        if size_bytes > self.max_file_size_bytes:
            raise DocumentTooLargeError(
                f"File size ({size_bytes} bytes) exceeds the maximum allowed size "
                f"of {self.max_file_size_bytes} bytes."
            )

        file_hash = hashlib.sha256(content).hexdigest()
        document_id = f"doc_{file_hash[:24]}"

        if extension == ".pdf":
            pages = self._extract_pdf(content)
        elif extension == ".docx":
            pages = self._extract_docx(content)
        elif extension == ".txt":
            pages = self._extract_txt(content)
        else:
            raise DocumentValidationError(f"Unsupported file extension '{extension}'.")

        non_empty_pages = [page for page in pages if page.text]
        if not non_empty_pages:
            raise DocumentValidationError(
                f"Document '{safe_filename}' contains no extractable text."
            )

        return ExtractedDocument(
            document_id=document_id,
            filename=safe_filename,
            file_type=extension.lstrip("."),
            file_hash=file_hash,
            size_bytes=size_bytes,
            pages=non_empty_pages,
        )

    def _extract_pdf(self, content: bytes) -> list[ExtractedPage]:
        """Extract text page by page from a PDF using PyMuPDF."""
        import pymupdf

        pages: list[ExtractedPage] = []
        try:
            with pymupdf.open(stream=content, filetype="pdf") as pdf_doc:
                for page_index, page in enumerate(pdf_doc, start=1):
                    raw_text = page.get_text("text")
                    cleaned = _sanitize_extracted_text(raw_text)
                    if cleaned:
                        pages.append(ExtractedPage(text=cleaned, page_number=page_index))
        except DocumentIngestionError:
            raise
        except Exception as exc:
            raise DocumentExtractionError(
                f"Failed to extract text from PDF document: {exc}"
            ) from exc
        return pages

    def _extract_docx(self, content: bytes) -> list[ExtractedPage]:
        """Extract paragraph and table text from a DOCX file using python-docx."""
        from docx import Document as DocxDocument

        try:
            doc = DocxDocument(BytesIO(content))
            parts: list[str] = []

            for paragraph in doc.paragraphs:
                text = paragraph.text.strip()
                if text:
                    parts.append(text)

            for table in doc.tables:
                for row in table.rows:
                    row_cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
                    if row_cells:
                        parts.append(" | ".join(row_cells))

            combined = _sanitize_extracted_text("\n".join(parts))
            if not combined:
                return []
            return [ExtractedPage(text=combined, page_number=None)]
        except DocumentIngestionError:
            raise
        except Exception as exc:
            raise DocumentExtractionError(
                f"Failed to extract text from DOCX document: {exc}"
            ) from exc

    def _extract_txt(self, content: bytes) -> list[ExtractedPage]:
        """Extract plain text from a TXT file using standard Python decoding."""
        if b"\x00" in content:
            raise DocumentValidationError("TXT file appears to contain binary data.")

        decoded: str | None = None
        for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
            try:
                decoded = content.decode(encoding)
                break
            except UnicodeDecodeError:
                continue

        if decoded is None:
            raise DocumentExtractionError("Unable to decode TXT document text.")

        cleaned = _sanitize_extracted_text(decoded)
        if not cleaned:
            return []
        return [ExtractedPage(text=cleaned, page_number=None)]

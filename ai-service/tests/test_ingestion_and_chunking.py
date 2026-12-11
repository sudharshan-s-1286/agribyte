"""Unit tests for document ingestion (PDF, DOCX, TXT) and text chunking."""

from io import BytesIO

from docx import Document as DocxDocument
import pymupdf
import pytest

from app.services.chunking_service import TextChunkingService
from app.services.ingestion_service import (
    DocumentExtractionError,
    DocumentIngestionService,
    DocumentTooLargeError,
    DocumentValidationError,
    ExtractedDocument,
    ExtractedPage,
)


def _create_pdf_bytes(pages: list[str]) -> bytes:
    """Create an in-memory multi-page PDF for testing."""
    doc = pymupdf.open()
    for text in pages:
        page = doc.new_page()
        page.insert_text((72, 72), text)
    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


def _create_docx_bytes(paragraphs: list[str], table_rows: list[list[str]] | None = None) -> bytes:
    """Create an in-memory DOCX document for testing."""
    doc = DocxDocument()
    for text in paragraphs:
        doc.add_paragraph(text)
    if table_rows:
        table = doc.add_table(rows=len(table_rows), cols=len(table_rows[0]))
        for r_idx, row in enumerate(table_rows):
            for c_idx, cell_text in enumerate(row):
                table.cell(r_idx, c_idx).text = cell_text
    buffer = BytesIO()
    doc.save(buffer)
    return buffer.getvalue()


def test_pdf_extraction_preserves_pages_and_filename() -> None:
    """PDF extraction should preserve page numbers and sanitized filename."""
    service = DocumentIngestionService()
    pdf_bytes = _create_pdf_bytes(
        [
            "Page one: Cotton ginning workflow.",
            "Page two: Loom weaving quality inspection.",
        ]
    )

    extracted = service.ingest_bytes("../../sop/workflow.pdf", pdf_bytes)

    assert extracted.filename == "workflow.pdf"
    assert extracted.file_type == "pdf"
    assert len(extracted.pages) == 2
    assert extracted.pages[0].page_number == 1
    assert "Cotton ginning workflow" in extracted.pages[0].text
    assert extracted.pages[1].page_number == 2
    assert "Loom weaving quality inspection" in extracted.pages[1].text


def test_docx_extraction_includes_paragraphs_and_tables() -> None:
    """DOCX extraction should extract both paragraphs and table rows."""
    service = DocumentIngestionService()
    docx_bytes = _create_docx_bytes(
        paragraphs=["Rural Manufacturing Safety SOP"],
        table_rows=[["Stage", "Check"], ["Weaving", "Thread tension"]],
    )

    extracted = service.ingest_bytes("safety.docx", docx_bytes)

    assert extracted.filename == "safety.docx"
    assert extracted.file_type == "docx"
    assert len(extracted.pages) == 1
    assert extracted.pages[0].page_number is None
    assert "Rural Manufacturing Safety SOP" in extracted.pages[0].text
    assert "Weaving | Thread tension" in extracted.pages[0].text


def test_txt_extraction_handles_utf8_bom() -> None:
    """TXT extraction should decode UTF-8 with BOM cleanly."""
    service = DocumentIngestionService()
    content = "\ufeffStep 1: Inspect raw cotton.\nStep 2: Spin yarn.".encode("utf-8")

    extracted = service.ingest_bytes("notes.txt", content)

    assert extracted.filename == "notes.txt"
    assert extracted.file_type == "txt"
    assert len(extracted.pages) == 1
    assert extracted.pages[0].page_number is None
    assert extracted.pages[0].text.startswith("Step 1: Inspect raw cotton.")


def test_invalid_file_handling() -> None:
    """Unsupported, empty, oversized, binary, and corrupt files must be rejected."""
    service = DocumentIngestionService(max_file_size_bytes=500)

    with pytest.raises(DocumentValidationError, match="Unsupported file extension"):
        service.ingest_bytes("malware.exe", b"MZ...")

    with pytest.raises(DocumentValidationError, match="empty"):
        service.ingest_bytes("empty.txt", b"")

    with pytest.raises(DocumentValidationError, match="no extractable text"):
        service.ingest_bytes("blank.txt", b"   \n\t  ")

    with pytest.raises(DocumentValidationError, match="binary"):
        service.ingest_bytes("binary.txt", b"hello\x00world")

    with pytest.raises(DocumentTooLargeError, match="exceeds"):
        service.ingest_bytes("large.txt", b"a" * 501)

    with pytest.raises(DocumentExtractionError):
        service.ingest_bytes("corrupt.pdf", b"%PDF-not-a-valid-pdf")

    with pytest.raises(DocumentExtractionError):
        service.ingest_bytes("corrupt.docx", b"not-a-zip-docx")


def test_chunking_preserves_metadata_overlap_and_stable_ids() -> None:
    """Chunking should produce deterministic IDs, preserve metadata, and skip empties."""
    doc = ExtractedDocument(
        document_id="doc_abc123",
        filename="sop.pdf",
        file_type="pdf",
        file_hash="abc123",
        size_bytes=200,
        pages=[
            ExtractedPage(
                text=(
                    "First sentence describes raw cotton sorting and grading. "
                    "Second sentence describes spinning preparation and moisture control. "
                    "Third sentence describes loom setup and warp tension calibration."
                ),
                page_number=3,
            ),
            ExtractedPage(text="   ", page_number=4),
        ],
    )

    chunker = TextChunkingService(chunk_size=90, chunk_overlap=20)
    chunks_first = chunker.chunk_document(doc)
    chunks_second = chunker.chunk_document(doc)

    assert len(chunks_first) >= 2
    assert chunks_first == chunks_second
    assert all(chunk.text.strip() for chunk in chunks_first)
    assert all(chunk.source == "sop.pdf" for chunk in chunks_first)
    assert all(chunk.page_number == 3 for chunk in chunks_first)
    assert [chunk.chunk_index for chunk in chunks_first] == list(range(len(chunks_first)))
    assert chunks_first[0].chunk_id == "doc_abc123_chunk_00000"


def test_chunker_rejects_invalid_overlap() -> None:
    """Chunker must reject overlap >= chunk_size."""
    with pytest.raises(ValueError, match="chunk_overlap"):
        TextChunkingService(chunk_size=100, chunk_overlap=100)

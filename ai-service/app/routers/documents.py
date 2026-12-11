"""Protected internal document ingestion and listing API router."""

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status

from app.config import Settings
from app.dependencies import get_app_settings, get_rag_service, verify_internal_api_key
from app.schemas.rag import (
    DocumentIngestResponse,
    DocumentListResponse,
    DocumentSummarySchema,
)
from app.services.embedding_service import EmbeddingModelError
from app.services.ingestion_service import (
    DocumentExtractionError,
    DocumentTooLargeError,
    DocumentValidationError,
)
from app.services.rag_service import RAGService
from app.services.vector_store_service import VectorStoreError

router = APIRouter(
    prefix="/api/v1/documents",
    tags=["Documents"],
    dependencies=[Depends(verify_internal_api_key)],
)


@router.post(
    "/ingest",
    response_model=DocumentIngestResponse,
    summary="Ingest a PDF, DOCX, or TXT document into the RAG vector store",
)
async def ingest_document(
    file: UploadFile = File(...),
    settings: Settings = Depends(get_app_settings),
    rag_service: RAGService = Depends(get_rag_service),
) -> DocumentIngestResponse:
    """Validate, extract, chunk, embed, and store an uploaded static document."""
    filename = file.filename or ""
    max_bytes = settings.max_upload_file_size_bytes

    try:
        chunks_buffer: list[bytes] = []
        total_read = 0
        while True:
            chunk = await file.read(1024 * 1024)
            if not chunk:
                break
            total_read += len(chunk)
            if total_read > max_bytes:
                raise DocumentTooLargeError(
                    f"Uploaded file exceeds the maximum allowed size of {max_bytes} bytes."
                )
            chunks_buffer.append(chunk)
        content = b"".join(chunks_buffer)
    finally:
        await file.close()

    try:
        outcome = rag_service.ingest_document(filename=filename, content=content)
    except DocumentTooLargeError as exc:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=str(exc),
        ) from exc
    except (DocumentValidationError, DocumentExtractionError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
    except (EmbeddingModelError, VectorStoreError) as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    return DocumentIngestResponse(
        status=outcome.status,
        document_id=outcome.document_id,
        filename=outcome.filename,
        file_type=outcome.file_type,
        pages_extracted=outcome.pages_extracted,
        chunks_created=outcome.chunks_created,
        duplicate=outcome.duplicate,
        message=outcome.message,
    )


@router.get(
    "",
    response_model=DocumentListResponse,
    summary="List ingested documents stored in the vector database",
)
def list_ingested_documents(
    rag_service: RAGService = Depends(get_rag_service),
) -> DocumentListResponse:
    """Return metadata summaries of all documents currently indexed in ChromaDB."""
    try:
        summaries = rag_service.list_documents()
        total_chunks = rag_service.total_chunks()
    except VectorStoreError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc

    return DocumentListResponse(
        total_documents=len(summaries),
        total_chunks=total_chunks,
        documents=[
            DocumentSummarySchema(
                document_id=item.document_id,
                filename=item.filename,
                file_type=item.file_type,
                chunk_count=item.chunk_count,
            )
            for item in summaries
        ],
    )

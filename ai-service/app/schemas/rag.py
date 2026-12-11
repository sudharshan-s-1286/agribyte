"""Schemas for Document RAG chatbot, live ERP tool results, and document ingestion."""

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


class ChatbotAskRequest(BaseModel):
    """Request payload for asking the Document RAG & Live ERP chatbot."""

    question: str = Field(
        ...,
        min_length=1,
        max_length=2000,
        description="Natural-language question to answer from uploaded documents or live ERP tools.",
        examples=["What is the production workflow?"],
    )
    top_k: int | None = Field(
        default=None,
        ge=1,
        le=20,
        description="Optional override for number of retrieved document chunks.",
    )
    source: str | None = Field(
        default=None,
        max_length=255,
        description="Optional filename filter for document retrieval.",
    )
    document_id: str | None = Field(
        default=None,
        max_length=128,
        description="Optional document ID filter for document retrieval.",
    )

    @field_validator("question")
    @classmethod
    def validate_non_blank_question(cls, value: str) -> str:
        """Reject blank or whitespace-only questions."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Question must not be blank.")
        return cleaned


class SourceReference(BaseModel):
    """Source excerpt and provenance metadata for a retrieved document chunk."""

    document_id: str
    source: str
    page_number: int | None = None
    chunk_id: str
    excerpt: str
    distance: float | None = None
    similarity: float | None = None


class RetrievalInfo(BaseModel):
    """Metadata describing the document retrieval step for a chatbot query."""

    top_k: int
    total_matches: int
    has_context: bool
    filters_applied: dict[str, str] = Field(default_factory=dict)


class LiveErpToolResultSchema(BaseModel):
    """Structured result from executing a registered read-only Express ERP tool."""

    tool_name: str
    domain: str
    status: str
    available: bool
    source: str
    message: str
    data: Any = None
    endpoint_configured: bool = False


class ChatbotAskResponse(BaseModel):
    """Structured response returned by POST /api/v1/chatbot/ask."""

    question: str
    answer: str
    answered: bool
    llm_configured: bool
    llm_provider: str
    sources: list[SourceReference]
    retrieval: RetrievalInfo
    route_type: Literal["document_rag", "live_erp", "combined"] = "document_rag"
    live_data: list[LiveErpToolResultSchema] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class ErpToolInfoSchema(BaseModel):
    """Read-only registration metadata for a live ERP tool."""

    name: str
    domain: str
    description: str
    permission_note: str
    read_only: bool
    configured: bool


class ErpToolsListResponse(BaseModel):
    """Response listing registered read-only live ERP tools."""

    express_configured: bool
    tools: list[ErpToolInfoSchema]


class LlmHealthResponse(BaseModel):
    """Diagnostic connectivity response for GET /api/v1/chatbot/llm-health."""

    status: str
    configured: bool
    api_key_configured: bool
    success: bool
    provider: str
    model: str
    api_base_url: str | None = None
    response: str | None = None
    error: str | None = None


class DocumentIngestResponse(BaseModel):
    """Response returned after ingesting a document into the RAG vector store."""

    status: str
    document_id: str
    filename: str
    file_type: str
    pages_extracted: int
    chunks_created: int
    duplicate: bool
    message: str


class DocumentSummarySchema(BaseModel):
    """Summary of an ingested document persisted in ChromaDB."""

    document_id: str
    filename: str
    file_type: str
    chunk_count: int


class DocumentListResponse(BaseModel):
    """Response listing ingested documents and total stored chunks."""

    total_documents: int
    total_chunks: int
    documents: list[DocumentSummarySchema]

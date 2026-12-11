"""End-to-end Document RAG and Live ERP orchestration service."""

from dataclasses import dataclass, field

from app.config import Settings, get_settings
from app.services.chunking_service import TextChunkingService
from app.services.embedding_service import EmbeddingService
from app.services.erp_tools import (
    ErpToolRegistry,
    ExpressLiveErpProvider,
    ToolExecutionResult,
)
from app.services.express_client import ExpressApiClient, ExpressAuthContext
from app.services.ingestion_service import DocumentIngestionService
from app.services.intent_router import IntentRouteType, IntentRouter, RoutingDecision
from app.services.llm_service import (
    BaseLLMProvider,
    build_rag_prompts,
    create_llm_provider,
)
from app.services.retrieval_service import RetrievalResult, RetrievalService, RetrievedChunk
from app.services.vector_store_service import StoredDocumentSummary, VectorStoreService

NO_CONTEXT_ANSWER = (
    "The uploaded documents do not contain relevant information to answer this question. "
    "Note that static document search cannot access live ERP records unless live ERP tools are used."
)

LLM_UNCONFIGURED_ANSWER = (
    "Relevant document excerpts were retrieved, but no LLM provider is currently configured "
    "to synthesize a natural-language answer. Review the returned sources or configure "
    "LLM_PROVIDER and LLM_API_KEY."
)


@dataclass(frozen=True)
class DocumentIngestOutcome:
    """Result of ingesting, chunking, embedding, and indexing a document."""

    status: str
    document_id: str
    filename: str
    file_type: str
    pages_extracted: int
    chunks_created: int
    duplicate: bool
    message: str


@dataclass(frozen=True)
class RAGAnswerResult:
    """Structured answer, document citations, and live ERP tool results."""

    question: str
    answer: str
    answered: bool
    llm_configured: bool
    llm_provider: str
    sources: list[RetrievedChunk]
    retrieval: RetrievalResult
    route_type: IntentRouteType = "document_rag"
    live_data: list[ToolExecutionResult] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


class RAGService:
    """Coordinates document ingestion, intent routing, retrieval, live ERP tools, and LLM generation."""

    def __init__(
        self,
        ingestion_service: DocumentIngestionService,
        chunking_service: TextChunkingService,
        embedding_service: EmbeddingService,
        vector_store_service: VectorStoreService,
        retrieval_service: RetrievalService,
        llm_provider: BaseLLMProvider,
        settings: Settings | None = None,
        intent_router: IntentRouter | None = None,
        erp_tool_registry: ErpToolRegistry | None = None,
    ) -> None:
        self._ingestion_service = ingestion_service
        self._chunking_service = chunking_service
        self._embedding_service = embedding_service
        self._vector_store_service = vector_store_service
        self._retrieval_service = retrieval_service
        self._llm_provider = llm_provider
        self._settings = settings or get_settings()
        self._intent_router = intent_router
        self._erp_tool_registry = erp_tool_registry

    @property
    def llm_provider(self) -> BaseLLMProvider:
        """Return the active LLM provider configured for this RAG service."""
        return self._llm_provider

    def ingest_document(self, filename: str, content: bytes) -> DocumentIngestOutcome:
        """Validate, extract, chunk, embed, and store a document in ChromaDB."""
        extracted = self._ingestion_service.ingest_bytes(filename=filename, content=content)

        if self._vector_store_service.document_exists(extracted.document_id):
            return DocumentIngestOutcome(
                status="duplicate",
                document_id=extracted.document_id,
                filename=extracted.filename,
                file_type=extracted.file_type,
                pages_extracted=len(extracted.pages),
                chunks_created=0,
                duplicate=True,
                message=(
                    f"Document '{extracted.filename}' has already been ingested "
                    f"(document_id={extracted.document_id})."
                ),
            )

        chunks = self._chunking_service.chunk_document(extracted)
        embeddings = self._embedding_service.embed_passages(
            [chunk.text for chunk in chunks]
        )
        added_count = self._vector_store_service.add_chunks(
            chunks=chunks,
            embeddings=embeddings,
        )

        if added_count == 0:
            return DocumentIngestOutcome(
                status="duplicate",
                document_id=extracted.document_id,
                filename=extracted.filename,
                file_type=extracted.file_type,
                pages_extracted=len(extracted.pages),
                chunks_created=0,
                duplicate=True,
                message=(
                    f"Document '{extracted.filename}' has already been ingested "
                    f"(document_id={extracted.document_id})."
                ),
            )

        return DocumentIngestOutcome(
            status="ingested",
            document_id=extracted.document_id,
            filename=extracted.filename,
            file_type=extracted.file_type,
            pages_extracted=len(extracted.pages),
            chunks_created=added_count,
            duplicate=False,
            message=f"Successfully ingested '{extracted.filename}' into {added_count} chunks.",
        )

    def list_documents(self) -> list[StoredDocumentSummary]:
        """List all documents currently stored in the vector database."""
        return self._vector_store_service.list_documents()

    def total_chunks(self) -> int:
        """Return total number of stored chunks."""
        return self._vector_store_service.count()

    def list_registered_erp_tools(self) -> list[dict]:
        """List registered read-only ERP tools and whether their Express endpoints are configured."""
        if self._erp_tool_registry is None:
            return []
        return self._erp_tool_registry.list_tools()

    def ask(
        self,
        question: str,
        top_k: int | None = None,
        source: str | None = None,
        document_id: str | None = None,
        auth_context: ExpressAuthContext | None = None,
    ) -> RAGAnswerResult:
        """Route a question across Document RAG, Live ERP tools, or both."""
        cleaned_question = (question or "").strip()
        if not cleaned_question:
            raise ValueError("Question must not be empty.")

        if self._intent_router is None or self._erp_tool_registry is None:
            return self._handle_document_only(
                question=cleaned_question,
                top_k=top_k,
                source=source,
                document_id=document_id,
            )

        decision: RoutingDecision = self._intent_router.classify(cleaned_question)

        if decision.route_type == "document_rag":
            return self._handle_document_only(
                question=cleaned_question,
                top_k=top_k,
                source=source,
                document_id=document_id,
            )

        if decision.route_type == "live_erp":
            return self._handle_live_erp_only(
                question=cleaned_question,
                tool_names=decision.selected_tools,
                top_k=top_k,
                auth_context=auth_context,
            )

        return self._handle_combined(
            question=cleaned_question,
            tool_names=decision.selected_tools,
            top_k=top_k,
            source=source,
            document_id=document_id,
            auth_context=auth_context,
        )

    def _handle_document_only(
        self,
        question: str,
        top_k: int | None,
        source: str | None,
        document_id: str | None,
    ) -> RAGAnswerResult:
        """Execute Phase 2 static Document RAG pipeline."""
        retrieval_result = self._retrieval_service.retrieve(
            question=question,
            top_k=top_k,
            source=source,
            document_id=document_id,
        )

        if not retrieval_result.chunks:
            return RAGAnswerResult(
                question=retrieval_result.query,
                answer=NO_CONTEXT_ANSWER,
                answered=False,
                llm_configured=self._llm_provider.is_configured,
                llm_provider=self._llm_provider.provider_name,
                sources=[],
                retrieval=retrieval_result,
                route_type="document_rag",
            )

        if not self._llm_provider.is_configured:
            return RAGAnswerResult(
                question=retrieval_result.query,
                answer=LLM_UNCONFIGURED_ANSWER,
                answered=False,
                llm_configured=False,
                llm_provider=self._llm_provider.provider_name,
                sources=retrieval_result.chunks,
                retrieval=retrieval_result,
                route_type="document_rag",
            )

        system_prompt, user_prompt = build_rag_prompts(
            question=retrieval_result.query,
            chunks=retrieval_result.chunks,
        )
        llm_response = self._llm_provider.generate(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
        )

        return RAGAnswerResult(
            question=retrieval_result.query,
            answer=llm_response.content,
            answered=True,
            llm_configured=True,
            llm_provider=llm_response.provider,
            sources=retrieval_result.chunks,
            retrieval=retrieval_result,
            route_type="document_rag",
        )

    def _handle_live_erp_only(
        self,
        question: str,
        tool_names: list[str],
        top_k: int | None,
        auth_context: ExpressAuthContext | None,
    ) -> RAGAnswerResult:
        """Execute registered read-only Express ERP tools without touching document vectors."""
        resolved_top_k = top_k if top_k is not None else self._settings.retrieval_top_k
        empty_retrieval = RetrievalResult(
            query=question,
            top_k=resolved_top_k,
            chunks=[],
            filters_applied={},
        )

        assert self._erp_tool_registry is not None
        tool_results = self._erp_tool_registry.execute_tools(
            tool_names=tool_names,
            auth_context=auth_context,
        )

        successful = [item for item in tool_results if item.available]
        warnings = [item.message for item in tool_results if not item.available]

        if not successful:
            explanation = (
                "Live ERP data could not be retrieved from the Express backend. "
                + (" ".join(warnings) if warnings else "No matching live ERP tools succeeded.")
            )
            return RAGAnswerResult(
                question=question,
                answer=explanation,
                answered=False,
                llm_configured=self._llm_provider.is_configured,
                llm_provider=self._llm_provider.provider_name,
                sources=[],
                retrieval=empty_retrieval,
                route_type="live_erp",
                live_data=tool_results,
                warnings=warnings,
            )

        if self._llm_provider.is_configured:
            system_prompt, user_prompt = build_rag_prompts(
                question=question,
                chunks=[],
                live_results=successful,
                unavailable_notes=warnings,
            )
            llm_response = self._llm_provider.generate(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
            )
            answer_text = llm_response.content
            provider_used = llm_response.provider
        else:
            domains = ", ".join(item.domain for item in successful)
            answer_text = (
                f"Retrieved live ERP data from the Express backend ({domains}). "
                "No LLM provider is configured to format a conversational summary; "
                "see live_data for the verified Express response."
            )
            if warnings:
                answer_text += " Unavailable tools: " + " ".join(warnings)
            provider_used = self._llm_provider.provider_name

        return RAGAnswerResult(
            question=question,
            answer=answer_text,
            answered=True,
            llm_configured=self._llm_provider.is_configured,
            llm_provider=provider_used,
            sources=[],
            retrieval=empty_retrieval,
            route_type="live_erp",
            live_data=tool_results,
            warnings=warnings,
        )

    def _handle_combined(
        self,
        question: str,
        tool_names: list[str],
        top_k: int | None,
        source: str | None,
        document_id: str | None,
        auth_context: ExpressAuthContext | None,
    ) -> RAGAnswerResult:
        """Retrieve document context and live ERP data separately, then combine verified results."""
        retrieval_result = self._retrieval_service.retrieve(
            question=question,
            top_k=top_k,
            source=source,
            document_id=document_id,
        )

        assert self._erp_tool_registry is not None
        tool_results = self._erp_tool_registry.execute_tools(
            tool_names=tool_names,
            auth_context=auth_context,
        )

        successful_live = [item for item in tool_results if item.available]
        warnings = [item.message for item in tool_results if not item.available]
        if not retrieval_result.chunks:
            warnings.append("No relevant uploaded document excerpts were found for the document portion of this question.")

        if not retrieval_result.chunks and not successful_live:
            return RAGAnswerResult(
                question=retrieval_result.query,
                answer=(
                    "Neither relevant uploaded documents nor live ERP data could be retrieved for this question. "
                    + " ".join(warnings)
                ).strip(),
                answered=False,
                llm_configured=self._llm_provider.is_configured,
                llm_provider=self._llm_provider.provider_name,
                sources=[],
                retrieval=retrieval_result,
                route_type="combined",
                live_data=tool_results,
                warnings=warnings,
            )

        if self._llm_provider.is_configured:
            system_prompt, user_prompt = build_rag_prompts(
                question=retrieval_result.query,
                chunks=retrieval_result.chunks,
                live_results=successful_live,
                unavailable_notes=warnings,
            )
            llm_response = self._llm_provider.generate(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
            )
            return RAGAnswerResult(
                question=retrieval_result.query,
                answer=llm_response.content,
                answered=True,
                llm_configured=True,
                llm_provider=llm_response.provider,
                sources=retrieval_result.chunks,
                retrieval=retrieval_result,
                route_type="combined",
                live_data=tool_results,
                warnings=warnings,
            )

        parts: list[str] = []
        if retrieval_result.chunks:
            parts.append(
                "Relevant document excerpts were retrieved, but no LLM provider is configured to synthesize them."
            )
        if successful_live:
            domains = ", ".join(item.domain for item in successful_live)
            parts.append(
                f"Verified live ERP data was retrieved from the Express backend ({domains})."
            )
        if warnings:
            parts.append("Notes: " + " ".join(warnings))

        return RAGAnswerResult(
            question=retrieval_result.query,
            answer=" ".join(parts),
            answered=bool(successful_live and not retrieval_result.chunks),
            llm_configured=False,
            llm_provider=self._llm_provider.provider_name,
            sources=retrieval_result.chunks,
            retrieval=retrieval_result,
            route_type="combined",
            live_data=tool_results,
            warnings=warnings,
        )


def build_rag_service(
    settings: Settings | None = None,
    llm_provider: BaseLLMProvider | None = None,
) -> RAGService:
    """Create a fully wired RAGService from application settings."""
    app_settings = settings or get_settings()
    ingestion_service = DocumentIngestionService(settings=app_settings)
    chunking_service = TextChunkingService(settings=app_settings)
    embedding_service = EmbeddingService(settings=app_settings)
    vector_store_service = VectorStoreService(settings=app_settings)
    retrieval_service = RetrievalService(
        embedding_service=embedding_service,
        vector_store_service=vector_store_service,
        settings=app_settings,
    )
    resolved_llm_provider = llm_provider or create_llm_provider(settings=app_settings)
    express_client = ExpressApiClient(settings=app_settings)
    erp_provider = ExpressLiveErpProvider(
        express_client=express_client,
        settings=app_settings,
    )
    erp_tool_registry = ErpToolRegistry(provider=erp_provider)
    intent_router = IntentRouter(
        llm_provider=resolved_llm_provider,
        enable_llm_routing=app_settings.enable_llm_intent_routing,
    )
    return RAGService(
        ingestion_service=ingestion_service,
        chunking_service=chunking_service,
        embedding_service=embedding_service,
        vector_store_service=vector_store_service,
        retrieval_service=retrieval_service,
        llm_provider=resolved_llm_provider,
        settings=app_settings,
        intent_router=intent_router,
        erp_tool_registry=erp_tool_registry,
    )

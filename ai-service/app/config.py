"""Environment-based configuration for the AI service."""

import json
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ENV_FILE_PATH = PROJECT_ROOT / ".env"


class Settings(BaseSettings):
    """Application settings loaded from environment variables and `.env`."""

    app_name: str = Field(
        default="Rural Manufacturing ERP AI Service",
        description="Human-readable service name shown in OpenAPI docs.",
    )
    app_version: str = Field(
        default="0.1.0",
        description="Semantic version of the AI service.",
    )
    app_description: str = Field(
        default=(
            "Independent FastAPI AI microservice for the Rural Manufacturing ERP. "
            "Communicates with the Express backend over HTTP APIs."
        ),
        description="Service description shown in Swagger / OpenAPI documentation.",
    )
    environment: str = Field(
        default="development",
        description="Runtime environment (e.g. development, staging, production, test).",
    )
    debug: bool = Field(
        default=False,
        description="Enable debug mode.",
    )
    log_level: str = Field(
        default="info",
        description="Logging level (info, debug, warning, error).",
    )
    host: str = Field(
        default="0.0.0.0",
        description="Bind host for Uvicorn.",
    )
    port: int = Field(
        default=8000,
        ge=1,
        le=65535,
        description="Bind port for Uvicorn.",
    )
    internal_api_key: str = Field(
        default="",
        description="Shared internal API key for Express-to-FastAPI service calls.",
    )
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: [
            "http://localhost:5000",
            "http://localhost:5173",
        ],
        description="Allowed CORS origins (comma-separated string or JSON list).",
    )
    cors_allow_credentials: bool = Field(
        default=True,
        description="Whether CORS requests allow credentials.",
    )

    # Document ingestion & chunking
    max_upload_file_size_mb: int = Field(
        default=10,
        ge=1,
        le=100,
        description="Maximum allowed uploaded document size in megabytes.",
    )
    allowed_document_extensions: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: [".pdf", ".docx", ".txt"],
        description="Allowed document file extensions.",
    )
    chunk_size: int = Field(
        default=800,
        ge=50,
        le=8000,
        description="Maximum character length of each document chunk.",
    )
    chunk_overlap: int = Field(
        default=120,
        ge=0,
        le=4000,
        description="Character overlap between consecutive chunks.",
    )

    # Embeddings
    embedding_model_name: str = Field(
        default="intfloat/multilingual-e5-small",
        description="SentenceTransformer model name used for document and query embeddings.",
    )
    embedding_device: str = Field(
        default="cpu",
        description="Torch/inference device for embeddings (cpu recommended).",
    )
    embedding_batch_size: int = Field(
        default=32,
        ge=1,
        le=256,
        description="Batch size for passage embedding generation.",
    )

    # Vector store (ChromaDB)
    chroma_persist_directory: str = Field(
        default="./data/chroma",
        description="Filesystem directory for persistent ChromaDB storage.",
    )
    chroma_collection_name: str = Field(
        default="erp_documents",
        description="ChromaDB collection name for ingested documents.",
    )

    # Retrieval
    retrieval_top_k: int = Field(
        default=5,
        ge=1,
        le=50,
        description="Default number of chunks retrieved for a user question.",
    )
    retrieval_max_distance: float = Field(
        default=0.65,
        ge=0.0,
        le=2.0,
        description="Maximum cosine distance allowed for a retrieved chunk to be considered relevant.",
    )

    # Configurable LLM provider (never hardcode API keys)
    llm_provider: str = Field(
        default="none",
        description="LLM provider identifier ('none' or 'openai_compatible').",
    )
    llm_api_base_url: str = Field(
        default="https://api.openai.com/v1",
        description="Base URL for an OpenAI-compatible chat completions API.",
    )
    llm_api_key: str = Field(
        default="",
        description="API key for the configured hosted LLM provider.",
    )
    llm_model: str = Field(
        default="gpt-4o-mini",
        description="Model identifier passed to the configured LLM provider.",
    )
    llm_timeout_seconds: float = Field(
        default=30.0,
        ge=1.0,
        le=120.0,
        description="HTTP timeout in seconds for LLM API calls.",
    )
    llm_temperature: float = Field(
        default=0.1,
        ge=0.0,
        le=1.0,
        description="Sampling temperature for grounded RAG responses.",
    )
    llm_max_tokens: int = Field(
        default=512,
        ge=64,
        le=4096,
        description="Maximum output tokens requested from the LLM provider.",
    )

    # Phase 3: Express Backend Live ERP Integration (never connect directly to MongoDB)
    express_api_base_url: str = Field(
        default="",
        description="Base URL of the Express backend API (empty until contract/deployment is configured).",
    )
    express_api_timeout_seconds: float = Field(
        default=10.0,
        ge=1.0,
        le=60.0,
        description="HTTP timeout in seconds for read-only Express ERP API calls.",
    )
    express_endpoint_paths: Annotated[dict[str, str], NoDecode] = Field(
        default_factory=dict,
        description=(
            "Optional JSON mapping of registered ERP tool names to Express read-only paths "
            "(populated only once agreed with the backend developer)."
        ),
    )
    enable_llm_intent_routing: bool = Field(
        default=False,
        description="When true and an LLM is configured, use LLM-assisted intent/tool classification.",
    )

    # Phase 4 / 4.1: Fabric Defect Vision Inspection
    fabric_defect_model_path: str = Field(
        default="app/models/fabric_defect/exp_b_yolo11s_seg/best.pt",
        description="Filesystem path to the selected trained YOLO segmentation fabric defect checkpoint.",
    )
    fabric_defect_confidence_threshold: float = Field(
        default=0.25,
        ge=0.01,
        le=0.99,
        description="Default confidence threshold for fabric defect detections.",
    )
    fabric_defect_iou_threshold: float = Field(
        default=0.45,
        ge=0.05,
        le=0.95,
        description="NMS IoU threshold for fabric defect detections.",
    )
    fabric_defect_imgsz: int = Field(
        default=640,
        ge=128,
        le=1280,
        description="Inference image size passed to the YOLO segmentation model.",
    )
    fabric_defect_device: str = Field(
        default="auto",
        description="Inference device ('auto', 'cpu', or CUDA device index like '0').",
    )
    max_quality_image_size_mb: int = Field(
        default=10,
        ge=1,
        le=50,
        description="Maximum allowed uploaded fabric image size in megabytes.",
    )
    allowed_quality_image_extensions: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: [".jpg", ".jpeg", ".png", ".bmp", ".webp"],
        description="Allowed uploaded fabric image file extensions.",
    )

    # Phase 7: Demand Forecasting
    express_demand_history_endpoint: str = Field(
        default="",
        description=(
            "Optional agreed relative Express GET endpoint path for historical product demand "
            "(empty until contracted with the Express backend developer)."
        ),
    )
    forecast_min_observations_ma: int = Field(
        default=3,
        ge=2,
        le=30,
        description="Minimum historical periods required for Moving Average / Weighted Moving Average.",
    )
    forecast_default_ma_window: int = Field(
        default=3,
        ge=2,
        le=30,
        description="Default window length for Moving Average / Weighted Moving Average.",
    )
    forecast_min_seasonal_cycles: int = Field(
        default=2,
        ge=2,
        le=10,
        description="Minimum complete seasonal cycles required for Seasonal Naive and Holt-Winters.",
    )
    forecast_max_horizon: int = Field(
        default=36,
        ge=1,
        le=365,
        description="Maximum allowed forecast horizon periods.",
    )

    model_config = SettingsConfigDict(
        env_file=ENV_FILE_PATH,
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    @property
    def max_upload_file_size_bytes(self) -> int:
        """Return maximum allowed upload size in bytes."""
        return self.max_upload_file_size_mb * 1024 * 1024

    @property
    def max_quality_image_size_bytes(self) -> int:
        """Return maximum allowed fabric image upload size in bytes."""
        return self.max_quality_image_size_mb * 1024 * 1024

    @property
    def resolved_fabric_defect_model_path(self) -> Path:
        """Resolve the configured model checkpoint path against the project root."""
        raw = Path(self.fabric_defect_model_path)
        return raw if raw.is_absolute() else (PROJECT_ROOT / raw)

    @field_validator("debug", mode="before")
    @classmethod
    def parse_debug_flag(cls, value: Any) -> bool:
        """Accept standard booleans and gracefully coerce log-level env strings like DEBUG=WARN."""
        if isinstance(value, bool):
            return value
        if isinstance(value, (int, float)):
            return bool(value)
        if isinstance(value, str):
            lowered = value.strip().lower()
            if lowered in {"true", "1", "yes", "on", "debug"}:
                return True
            if lowered in {"false", "0", "no", "off", "", "warn", "warning", "info", "error", "critical"}:
                return False
        raise ValueError("DEBUG must be a boolean or recognized log-level string.")

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: Any) -> list[str]:
        """Parse CORS origins from a comma-separated string or sequence."""
        if value is None:
            return []
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                return []
            if stripped.startswith("["):
                parsed = json.loads(stripped)
                if isinstance(parsed, list):
                    return [str(item).strip() for item in parsed if str(item).strip()]
            return [origin.strip() for origin in stripped.split(",") if origin.strip()]
        if isinstance(value, (list, tuple, set)):
            return [str(item).strip() for item in value if str(item).strip()]
        raise ValueError("CORS_ORIGINS must be a comma-separated string or list of origins.")

    @field_validator("allowed_document_extensions", "allowed_quality_image_extensions", mode="before")
    @classmethod
    def parse_allowed_extensions(cls, value: Any) -> list[str]:
        """Normalize allowed document extensions from string or sequence."""
        raw_items: list[str]
        if value is None:
            return []
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                return []
            if stripped.startswith("["):
                parsed = json.loads(stripped)
                raw_items = [str(item).strip() for item in parsed] if isinstance(parsed, list) else []
            else:
                raw_items = [item.strip() for item in stripped.split(",")]
        elif isinstance(value, (list, tuple, set)):
            raw_items = [str(item).strip() for item in value]
        else:
            raise ValueError("ALLOWED_DOCUMENT_EXTENSIONS must be a list or comma-separated string.")

        normalized: list[str] = []
        for item in raw_items:
            if not item:
                continue
            ext = item.lower() if item.startswith(".") else f".{item.lower()}"
            if ext not in normalized:
                normalized.append(ext)
        return normalized

    @field_validator("llm_provider", mode="before")
    @classmethod
    def normalize_llm_provider(cls, value: Any) -> str:
        """Normalize provider name."""
        if value is None:
            return "none"
        normalized = str(value).strip().lower()
        return normalized or "none"

    @field_validator("express_api_base_url", mode="before")
    @classmethod
    def validate_express_base_url(cls, value: Any) -> str:
        """Validate Express base URL format when configured."""
        if value is None:
            return ""
        cleaned = str(value).strip().rstrip("/")
        if not cleaned:
            return ""
        if not (cleaned.startswith("http://") or cleaned.startswith("https://")):
            raise ValueError("EXPRESS_API_BASE_URL must start with http:// or https://.")
        return cleaned

    @field_validator("express_endpoint_paths", mode="before")
    @classmethod
    def parse_express_endpoint_paths(cls, value: Any) -> dict[str, str]:
        """Parse optional Express endpoint path mapping from JSON string or dict."""
        if value is None:
            return {}
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                return {}
            parsed = json.loads(stripped)
            if not isinstance(parsed, dict):
                raise ValueError("EXPRESS_ENDPOINT_PATHS must be a JSON object.")
            value = parsed
        if isinstance(value, dict):
            return {
                str(k).strip(): str(v).strip()
                for k, v in value.items()
                if str(k).strip() and str(v).strip()
            }
        raise ValueError("EXPRESS_ENDPOINT_PATHS must be a dictionary or JSON object.")

    @model_validator(mode="after")
    def validate_chunk_settings(self) -> "Settings":
        """Ensure chunk overlap is strictly smaller than chunk size."""
        if self.chunk_overlap >= self.chunk_size:
            raise ValueError("CHUNK_OVERLAP must be strictly less than CHUNK_SIZE.")
        return self


def get_settings() -> Settings:
    """Read current environment settings (uncached so test monkeypatching works)."""
    return Settings()


get_settings.cache_clear = lambda: None  # type: ignore[attr-defined]

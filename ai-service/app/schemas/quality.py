"""Schemas for Phase 4 Fabric Defect quality inspection endpoints."""

from pydantic import BaseModel, Field


class QualityStatusResponse(BaseModel):
    """Response schema for the Phase 1 quality inspection status endpoint."""

    service: str
    status: str
    phase: str
    implemented: bool
    message: str


class BoundingBoxSchema(BaseModel):
    """Axis-aligned pixel bounding box [x1, y1, x2, y2]."""

    x1: float
    y1: float
    x2: float
    y2: float


class DefectDetectionSchema(BaseModel):
    """Single predicted fabric defect detection with optional segmentation polygon."""

    class_id: int
    defect_class: str
    confidence: float = Field(ge=0.0, le=1.0)
    bbox: BoundingBoxSchema
    polygon: list[list[float]] | None = None
    mask_area_pixels: float | None = None


class QualityInspectResponse(BaseModel):
    """Response returned by POST /api/v1/quality/inspect (assistant output only)."""

    status: str
    model_available: bool
    filename: str
    image_width: int
    image_height: int
    defects_detected: int
    detections: list[DefectDetectionSchema] = Field(default_factory=list)
    defect_summary: dict[str, int] = Field(default_factory=dict)
    inference_time_ms: float | None = None
    human_review_required: bool = True
    decision_policy: str
    message: str


class QualityModelStatusResponse(BaseModel):
    """Response returned by GET /api/v1/quality/model-status."""

    service: str
    status: str
    model_available: bool
    model_loaded: bool
    model_path: str
    architecture: str
    task: str
    classes: list[str]
    device: str
    human_review_required: bool = True
    message: str

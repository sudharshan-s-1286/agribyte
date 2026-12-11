"""Quality inspection API router (Phase 1 scaffolding)."""

from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter(
    prefix="/api/v1/quality",
    tags=["Quality"],
)


class QualityStatusResponse(BaseModel):
    """Response schema for the temporary quality inspection status endpoint."""

    service: str
    status: str
    phase: str
    implemented: bool
    message: str


@router.get(
    "/status",
    response_model=QualityStatusResponse,
    summary="Get quality inspection module status",
)
def get_quality_status() -> QualityStatusResponse:
    """Return current Phase 1 readiness status for the quality inspection module."""
    return QualityStatusResponse(
        service="quality",
        status="ok",
        phase="phase-1",
        implemented=False,
        message=(
            "Quality router is active. Fabric defect vision inference is not implemented yet."
        ),
    )

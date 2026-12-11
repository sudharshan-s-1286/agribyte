"""Quality inspection API router (Phase 1 status + Phase 4 Fabric Defect vision inference)."""

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import JSONResponse

from app.config import Settings
from app.dependencies import get_app_settings, get_vision_service, verify_internal_api_key
from app.schemas.quality import (
    BoundingBoxSchema,
    DefectDetectionSchema,
    QualityInspectResponse,
    QualityModelStatusResponse,
    QualityStatusResponse,
)
from app.services.vision_service import (
    FabricDefectVisionService,
    ImageTooLargeError,
    ImageValidationError,
)

router = APIRouter(
    prefix="/api/v1/quality",
    tags=["Quality"],
)


@router.get(
    "/status",
    response_model=QualityStatusResponse,
    summary="Get quality inspection module status",
)
def get_quality_status() -> QualityStatusResponse:
    """Return current Phase 1 compatibility status for the quality inspection module."""
    return QualityStatusResponse(
        service="quality",
        status="ok",
        phase="phase-1",
        implemented=False,
        message=(
            "Quality router is active. Fabric defect vision inference is not implemented yet."
        ),
    )


@router.get(
    "/model-status",
    response_model=QualityModelStatusResponse,
    summary="Get Phase 4 fabric defect segmentation model readiness",
    dependencies=[Depends(verify_internal_api_key)],
)
def get_quality_model_status(
    vision_service: FabricDefectVisionService = Depends(get_vision_service),
) -> QualityModelStatusResponse:
    """Return trained model availability, architecture, classes, and human-review policy."""
    return QualityModelStatusResponse(**vision_service.get_model_status())


@router.post(
    "/inspect",
    response_model=QualityInspectResponse,
    summary="Inspect a fabric image for defects (assistant output only)",
    dependencies=[Depends(verify_internal_api_key)],
)
async def inspect_fabric_image(
    file: UploadFile = File(...),
    confidence: float | None = Query(
        default=None,
        ge=0.01,
        le=0.99,
        description="Optional confidence threshold override.",
    ),
    settings: Settings = Depends(get_app_settings),
    vision_service: FabricDefectVisionService = Depends(get_vision_service),
) -> QualityInspectResponse | JSONResponse:
    """Validate an uploaded fabric image and return defect predictions for human review."""
    filename = file.filename or ""
    max_bytes = settings.max_quality_image_size_bytes

    try:
        chunks_buffer: list[bytes] = []
        total_read = 0
        while True:
            chunk = await file.read(1024 * 1024)
            if not chunk:
                break
            total_read += len(chunk)
            if total_read > max_bytes:
                raise ImageTooLargeError(
                    f"Uploaded image exceeds the maximum allowed size of {max_bytes} bytes."
                )
            chunks_buffer.append(chunk)
        content = b"".join(chunks_buffer)
    finally:
        await file.close()

    try:
        outcome = vision_service.inspect_image(
            filename=filename,
            content=content,
            confidence_threshold=confidence,
        )
    except ImageTooLargeError as exc:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=str(exc),
        ) from exc
    except ImageValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    detections = [
        DefectDetectionSchema(
            class_id=item.class_id,
            defect_class=item.defect_class,
            confidence=item.confidence,
            bbox=BoundingBoxSchema(
                x1=item.bbox[0],
                y1=item.bbox[1],
                x2=item.bbox[2],
                y2=item.bbox[3],
            ),
            polygon=item.polygon,
            mask_area_pixels=item.mask_area_pixels,
        )
        for item in outcome.detections
    ]

    response_payload = QualityInspectResponse(
        status=outcome.status,
        model_available=outcome.model_available,
        filename=outcome.filename,
        image_width=outcome.image_width,
        image_height=outcome.image_height,
        defects_detected=len(detections),
        detections=detections,
        defect_summary=outcome.defect_summary,
        inference_time_ms=outcome.inference_time_ms,
        human_review_required=outcome.human_review_required,
        decision_policy=outcome.decision_policy,
        message=outcome.message,
    )

    if not outcome.model_available:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content=response_payload.model_dump(),
        )

    return response_payload

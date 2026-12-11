"""Fabric defect vision inspection service with lazy YOLO11n-seg loading."""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from io import BytesIO
from pathlib import Path
import time
from typing import Any

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from app.config import Settings, get_settings

DEFAULT_DEFECT_CLASSES: tuple[str, ...] = (
    "Needle Mark Defect",
    "hole Defect",
    "missing yarn Defect",
    "stain Defect",
)

HUMAN_REVIEW_POLICY = (
    "AI inspection assistant only. A human quality inspector must review detections "
    "and make the final accept or reject decision."
)


class VisionServiceError(RuntimeError):
    """Base error for fabric defect vision inspection."""


class ImageValidationError(VisionServiceError):
    """Raised when an uploaded image fails format, emptiness, or decoding validation."""


class ImageTooLargeError(ImageValidationError):
    """Raised when an uploaded image exceeds the configured maximum size."""


class VisionModelUnavailableError(VisionServiceError):
    """Raised when the trained model checkpoint is missing or fails to load."""


@dataclass(frozen=True)
class DefectDetection:
    """Single predicted fabric defect detection."""

    class_id: int
    defect_class: str
    confidence: float
    bbox: tuple[float, float, float, float]
    polygon: list[list[float]] | None = None
    mask_area_pixels: float | None = None


@dataclass(frozen=True)
class VisionInspectionOutcome:
    """Structured result of inspecting a single fabric image."""

    status: str
    model_available: bool
    filename: str
    image_width: int
    image_height: int
    detections: list[DefectDetection] = field(default_factory=list)
    defect_summary: dict[str, int] = field(default_factory=dict)
    inference_time_ms: float | None = None
    human_review_required: bool = True
    decision_policy: str = HUMAN_REVIEW_POLICY
    message: str = ""


def _sanitize_image_filename(filename: str) -> str:
    """Strip directory parts and ensure a non-empty filename."""
    cleaned = Path(filename or "").name.strip()
    if not cleaned:
        raise ImageValidationError("Image filename must not be empty.")
    return cleaned


def _polygon_area(points: list[list[float]]) -> float:
    """Compute shoelace area in pixels for a 2D polygon."""
    if len(points) < 3:
        return 0.0
    xs = [pt[0] for pt in points]
    ys = [pt[1] for pt in points]
    area = 0.5 * abs(
        sum(xs[i] * ys[(i + 1) % len(points)] - xs[(i + 1) % len(points)] * ys[i] for i in range(len(points)))
    )
    return round(float(area), 2)


def _simplify_polygon(coords: np.ndarray, max_points: int = 64) -> list[list[float]]:
    """Downsample dense contour coordinates deterministically for compact API JSON."""
    pts = coords.tolist()
    if len(pts) <= max_points:
        return [[round(float(x), 2), round(float(y), 2)] for x, y in pts]
    step = len(pts) / max_points
    sampled = [pts[int(i * step)] for i in range(max_points)]
    return [[round(float(x), 2), round(float(y), 2)] for x, y in sampled]


def _default_yolo_loader(checkpoint_path: Path) -> Any:
    """Lazily import Ultralytics and load a trained local YOLO checkpoint."""
    from ultralytics import YOLO

    return YOLO(str(checkpoint_path))


class FabricDefectVisionService:
    """Lazy-loading YOLO segmentation inspection assistant for fabric defect detection."""

    task_name: str = "segment"

    def __init__(
        self,
        settings: Settings | None = None,
        model_path: Path | str | None = None,
        model_loader: Callable[[Path], Any] | None = None,
        allowed_extensions: Iterable[str] | None = None,
        max_image_size_bytes: int | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        if model_path is not None:
            raw = Path(model_path)
            self._model_path = raw if raw.is_absolute() else raw.resolve()
        else:
            self._model_path = self._settings.resolved_fabric_defect_model_path

        self.architecture_name: str = (
            "YOLO11s-seg"
            if "11s" in str(self._model_path).lower()
            else "YOLO11n-seg"
        )

        self._model_loader = model_loader or _default_yolo_loader
        self._model: Any | None = None
        self._load_error: str | None = None

        exts = allowed_extensions or self._settings.allowed_quality_image_extensions
        self.allowed_extensions: tuple[str, ...] = tuple(
            ext.lower() if ext.startswith(".") else f".{ext.lower()}"
            for ext in exts
        )
        self.max_image_size_bytes: int = (
            max_image_size_bytes
            if max_image_size_bytes is not None
            else self._settings.max_quality_image_size_bytes
        )

    @property
    def model_path(self) -> Path:
        """Return configured checkpoint path."""
        return self._model_path

    @property
    def is_model_loaded(self) -> bool:
        """Return True when the model has been loaded into memory."""
        return self._model is not None

    @property
    def is_checkpoint_available(self) -> bool:
        """Return True when a loaded model exists or the checkpoint file exists on disk."""
        return self._model is not None or self._model_path.is_file()

    def resolve_device(self) -> str:
        """Resolve runtime inference device without forcing GPU when CUDA is absent."""
        configured = (self._settings.fabric_defect_device or "auto").strip().lower()
        if configured and configured != "auto":
            return configured
        try:
            import torch

            return "0" if torch.cuda.is_available() else "cpu"
        except Exception:
            return "cpu"

    def _get_class_names(self) -> list[str]:
        if self._model is not None:
            names = getattr(self._model, "names", None)
            if isinstance(names, dict):
                return [str(names[k]) for k in sorted(names.keys())]
            if isinstance(names, (list, tuple)):
                return [str(n) for n in names]
        return list(DEFAULT_DEFECT_CLASSES)

    def get_model_status(self) -> dict[str, Any]:
        """Return current availability and configuration status without triggering download."""
        checkpoint_exists = self._model_path.is_file()
        available = self._model is not None or checkpoint_exists
        if self._load_error:
            status_str = "load_error"
            msg = f"Fabric defect model failed to load: {self._load_error}"
            available = False
        elif available:
            status_str = "ready"
            msg = (
                "Trained fabric defect segmentation model is loaded and ready."
                if self._model is not None
                else "Trained fabric defect segmentation checkpoint found and will load lazily on first inspection."
            )
        else:
            status_str = "model_not_found"
            msg = (
                f"Trained fabric defect model checkpoint not found at '{self._model_path}'. "
                "Run the Phase 4 training pipeline or configure FABRIC_DEFECT_MODEL_PATH."
            )

        return {
            "service": "quality_vision",
            "status": status_str,
            "model_available": available,
            "model_loaded": self.is_model_loaded,
            "model_path": str(self._model_path),
            "architecture": self.architecture_name,
            "task": self.task_name,
            "classes": self._get_class_names(),
            "device": (self._settings.fabric_defect_device or "auto").strip().lower() or "auto",
            "human_review_required": True,
            "message": msg,
        }

    def _ensure_model_loaded(self) -> Any:
        """Load the checkpoint lazily on first inference request."""
        if self._model is not None:
            return self._model

        if not self._model_path.is_file():
            raise VisionModelUnavailableError(
                f"Trained fabric defect model checkpoint not found at '{self._model_path}'."
            )

        try:
            self._model = self._model_loader(self._model_path)
            self._load_error = None
            return self._model
        except Exception as exc:
            self._load_error = str(exc)
            raise VisionModelUnavailableError(
                f"Failed to load fabric defect model from '{self._model_path}': {exc}"
            ) from exc

    def validate_and_decode_image(self, filename: str, content: bytes) -> tuple[str, Image.Image]:
        """Validate filename, extension, size, and safely decode image bytes to RGB."""
        safe_name = _sanitize_image_filename(filename)
        ext = Path(safe_name).suffix.lower()
        if ext not in self.allowed_extensions:
            allowed_str = ", ".join(self.allowed_extensions)
            raise ImageValidationError(
                f"Unsupported image format '{ext or 'none'}'. Allowed formats: {allowed_str}."
            )

        if not content:
            raise ImageValidationError("Uploaded image file is empty.")

        if len(content) > self.max_image_size_bytes:
            raise ImageTooLargeError(
                f"Uploaded image exceeds the maximum allowed size of {self.max_image_size_bytes} bytes."
            )

        try:
            with Image.open(BytesIO(content)) as probe:
                probe.verify()
            with Image.open(BytesIO(content)) as img:
                transposed = ImageOps.exif_transpose(img)
                rgb_image = transposed.convert("RGB")
        except (UnidentifiedImageError, OSError, ValueError) as exc:
            raise ImageValidationError(
                f"Uploaded file '{safe_name}' is corrupt or not a valid image."
            ) from exc

        if rgb_image.width <= 0 or rgb_image.height <= 0:
            raise ImageValidationError("Uploaded image has invalid zero dimensions.")

        return safe_name, rgb_image

    def inspect_image(
        self,
        filename: str,
        content: bytes,
        confidence_threshold: float | None = None,
    ) -> VisionInspectionOutcome:
        """Validate image and run fabric defect segmentation without automatic rejection decisions."""
        safe_name, rgb_image = self.validate_and_decode_image(filename=filename, content=content)
        width, height = rgb_image.size

        try:
            model = self._ensure_model_loaded()
        except VisionModelUnavailableError as exc:
            return VisionInspectionOutcome(
                status="model_unavailable",
                model_available=False,
                filename=safe_name,
                image_width=width,
                image_height=height,
                detections=[],
                defect_summary={},
                inference_time_ms=None,
                human_review_required=True,
                decision_policy=HUMAN_REVIEW_POLICY,
                message=str(exc),
            )

        conf = (
            confidence_threshold
            if confidence_threshold is not None
            else self._settings.fabric_defect_confidence_threshold
        )

        t0 = time.perf_counter()
        results = model.predict(
            source=rgb_image,
            conf=conf,
            iou=self._settings.fabric_defect_iou_threshold,
            imgsz=self._settings.fabric_defect_imgsz,
            device=self.resolve_device(),
            verbose=False,
        )
        inference_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        detections = self._parse_predictions(results=results, model=model)
        summary = dict(Counter(item.defect_class for item in detections))

        if detections:
            msg = (
                f"Detected {len(detections)} candidate defect region(s) across "
                f"{len(summary)} class(es). {HUMAN_REVIEW_POLICY}"
            )
        else:
            msg = f"No fabric defects detected above confidence {conf:.2f}. {HUMAN_REVIEW_POLICY}"

        return VisionInspectionOutcome(
            status="ok",
            model_available=True,
            filename=safe_name,
            image_width=width,
            image_height=height,
            detections=detections,
            defect_summary=summary,
            inference_time_ms=inference_ms,
            human_review_required=True,
            decision_policy=HUMAN_REVIEW_POLICY,
            message=msg,
        )

    def _parse_predictions(self, results: Any, model: Any) -> list[DefectDetection]:
        """Normalize Ultralytics detection/segmentation results into DefectDetection items."""
        if not results:
            return []

        first = results[0]
        boxes = getattr(first, "boxes", None)
        if boxes is None or len(boxes) == 0:
            return []

        names_map = getattr(first, "names", None) or getattr(model, "names", None) or {}
        masks = getattr(first, "masks", None)
        mask_polygons = getattr(masks, "xy", None) if masks is not None else None

        xyxy_list = boxes.xyxy.tolist() if hasattr(boxes.xyxy, "tolist") else list(boxes.xyxy)
        conf_list = boxes.conf.tolist() if hasattr(boxes.conf, "tolist") else list(boxes.conf)
        cls_list = boxes.cls.tolist() if hasattr(boxes.cls, "tolist") else list(boxes.cls)

        detections: list[DefectDetection] = []
        for idx, (coords, score, raw_cls) in enumerate(zip(xyxy_list, conf_list, cls_list)):
            class_id = int(raw_cls)
            if isinstance(names_map, dict):
                label = str(names_map.get(class_id, f"class_{class_id}"))
            elif isinstance(names_map, (list, tuple)) and 0 <= class_id < len(names_map):
                label = str(names_map[class_id])
            else:
                label = (
                    DEFAULT_DEFECT_CLASSES[class_id]
                    if 0 <= class_id < len(DEFAULT_DEFECT_CLASSES)
                    else f"class_{class_id}"
                )

            polygon_pts: list[list[float]] | None = None
            area_px: float | None = None
            if mask_polygons is not None and idx < len(mask_polygons):
                poly_arr = np.asarray(mask_polygons[idx])
                if poly_arr.ndim == 2 and len(poly_arr) >= 3:
                    polygon_pts = _simplify_polygon(poly_arr)
                    area_px = _polygon_area(polygon_pts)

            detections.append(
                DefectDetection(
                    class_id=class_id,
                    defect_class=label,
                    confidence=round(float(score), 4),
                    bbox=(
                        round(float(coords[0]), 2),
                        round(float(coords[1]), 2),
                        round(float(coords[2]), 2),
                        round(float(coords[3]), 2),
                    ),
                    polygon=polygon_pts,
                    mask_area_pixels=area_px,
                )
            )

        return detections

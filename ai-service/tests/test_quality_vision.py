"""Unit and FastAPI integration tests for Phase 4 Fabric Defect vision inspection."""

from io import BytesIO
from pathlib import Path
from types import SimpleNamespace

from fastapi.testclient import TestClient
import numpy as np
from PIL import Image

from app.config import Settings
from app.main import create_app
from app.services.vision_service import FabricDefectVisionService


def _make_image_bytes(fmt: str = "JPEG", size: tuple[int, int] = (120, 90)) -> bytes:
    img = Image.new("RGB", size, color=(180, 175, 165))
    buf = BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


class _FakeBoxes:
    def __init__(self, xyxy, conf, cls):
        self.xyxy = np.asarray(xyxy, dtype=float)
        self.conf = np.asarray(conf, dtype=float)
        self.cls = np.asarray(cls, dtype=float)

    def __len__(self) -> int:
        return len(self.cls)


class _FakeMasks:
    def __init__(self, polygons):
        self.xy = [np.asarray(poly, dtype=float) for poly in polygons]


class _FakeYoloModel:
    def __init__(self, detections: list[dict] | None = None) -> None:
        self.names = {
            0: "Needle Mark Defect",
            1: "hole Defect",
            2: "missing yarn Defect",
            3: "stain Defect",
        }
        self._detections = detections if detections is not None else []
        self.predict_calls: list[dict] = []

    def predict(self, source, conf, iou, imgsz, device, verbose=False):
        self.predict_calls.append(
            {
                "size": source.size,
                "conf": conf,
                "iou": iou,
                "imgsz": imgsz,
                "device": device,
            }
        )
        if not self._detections:
            return [SimpleNamespace(boxes=_FakeBoxes([], [], []), masks=None, names=self.names)]

        xyxy = [d["bbox"] for d in self._detections]
        confs = [d["conf"] for d in self._detections]
        clss = [d["cls"] for d in self._detections]
        polys = [d["polygon"] for d in self._detections]
        return [
            SimpleNamespace(
                boxes=_FakeBoxes(xyxy, confs, clss),
                masks=_FakeMasks(polys),
                names=self.names,
            )
        ]


def test_missing_checkpoint_returns_clear_unavailable_response(tmp_path: Path) -> None:
    """Missing checkpoint must report model_not_found on status and 503 on /inspect."""
    missing_ckpt = tmp_path / "nonexistent_best.pt"
    settings = Settings(
        _env_file=None,
        internal_api_key="test-internal-key",
        fabric_defect_model_path=str(missing_ckpt),
    )
    app = create_app(settings)
    client = TestClient(app, headers={"X-Internal-API-Key": "test-internal-key"})

    status_resp = client.get("/api/v1/quality/model-status")
    assert status_resp.status_code == 200
    status_data = status_resp.json()
    assert status_data["status"] == "model_not_found"
    assert status_data["model_available"] is False
    assert status_data["model_loaded"] is False
    assert status_data["human_review_required"] is True

    inspect_resp = client.post(
        "/api/v1/quality/inspect",
        files={"file": ("fabric.jpg", _make_image_bytes(), "image/jpeg")},
    )
    assert inspect_resp.status_code == 503
    inspect_data = inspect_resp.json()
    assert inspect_data["status"] == "model_unavailable"
    assert inspect_data["model_available"] is False
    assert inspect_data["human_review_required"] is True
    assert "not found" in inspect_data["message"].lower()


def test_lazy_model_loading_and_load_failure(tmp_path: Path) -> None:
    """Model must only load on first inspection and handle loader exceptions cleanly."""
    ckpt = tmp_path / "best.pt"
    ckpt.write_bytes(b"fake-weights")

    loader_calls: list[Path] = []
    fake_model = _FakeYoloModel()

    def fake_loader(path: Path) -> _FakeYoloModel:
        loader_calls.append(path)
        return fake_model

    settings = Settings(_env_file=None, fabric_defect_model_path=str(ckpt))
    vision = FabricDefectVisionService(settings=settings, model_loader=fake_loader)

    # Instantiation and model-status must NOT trigger model download/load
    assert vision.is_model_loaded is False
    pre_status = vision.get_model_status()
    assert pre_status["model_available"] is True
    assert pre_status["model_loaded"] is False
    assert len(loader_calls) == 0

    # First inspection loads once; second reuses cached model
    first = vision.inspect_image("sample1.jpg", _make_image_bytes())
    second = vision.inspect_image("sample2.png", _make_image_bytes(fmt="PNG"))
    assert first.status == "ok"
    assert second.status == "ok"
    assert vision.is_model_loaded is True
    assert len(loader_calls) == 1

    # Loader exception reports load_error safely
    def broken_loader(path: Path):
        raise RuntimeError("corrupt checkpoint header")

    broken_vision = FabricDefectVisionService(settings=settings, model_loader=broken_loader)
    outcome = broken_vision.inspect_image("sample.jpg", _make_image_bytes())
    assert outcome.model_available is False
    assert outcome.status == "model_unavailable"
    assert "corrupt checkpoint header" in outcome.message
    assert broken_vision.get_model_status()["status"] == "load_error"


def test_valid_image_prediction_and_schema(tmp_path: Path) -> None:
    """POST /api/v1/quality/inspect must return classes, confidences, bboxes, and polygons."""
    ckpt = tmp_path / "best.pt"
    ckpt.write_bytes(b"fake-weights")

    fake_model = _FakeYoloModel(
        detections=[
            {
                "cls": 1,
                "conf": 0.8742,
                "bbox": [10.5, 20.0, 50.5, 60.0],
                "polygon": [[10.5, 20.0], [50.5, 20.0], [50.5, 60.0], [10.5, 60.0]],
            },
            {
                "cls": 3,
                "conf": 0.612,
                "bbox": [65.0, 15.0, 95.0, 45.0],
                "polygon": [[65.0, 15.0], [95.0, 15.0], [95.0, 45.0]],
            },
        ]
    )

    settings = Settings(
        _env_file=None,
        internal_api_key="test-internal-key",
        fabric_defect_model_path=str(ckpt),
        fabric_defect_device="cpu",
    )
    app = create_app(settings)
    app.state.vision_service = FabricDefectVisionService(
        settings=settings,
        model_loader=lambda _: fake_model,
    )
    client = TestClient(app, headers={"X-Internal-API-Key": "test-internal-key"})

    resp = client.post(
        "/api/v1/quality/inspect?confidence=0.35",
        files={"file": ("../nested/fabric_roll_01.jpg", _make_image_bytes(size=(160, 120)), "image/jpeg")},
    )
    assert resp.status_code == 200
    data = resp.json()

    assert data["status"] == "ok"
    assert data["model_available"] is True
    assert data["filename"] == "fabric_roll_01.jpg"
    assert data["image_width"] == 160
    assert data["image_height"] == 120
    assert data["defects_detected"] == 2
    assert data["defect_summary"] == {"hole Defect": 1, "stain Defect": 1}
    assert data["human_review_required"] is True
    assert "human quality inspector" in data["decision_policy"].lower()
    assert "rejected" not in data and "approved" not in data
    assert isinstance(data["inference_time_ms"], float)

    first_det = data["detections"][0]
    assert first_det["class_id"] == 1
    assert first_det["defect_class"] == "hole Defect"
    assert first_det["confidence"] == 0.8742
    assert first_det["bbox"] == {"x1": 10.5, "y1": 20.0, "x2": 50.5, "y2": 60.0}
    assert len(first_det["polygon"]) == 4
    assert first_det["mask_area_pixels"] == 1600.0
    assert fake_model.predict_calls[0]["conf"] == 0.35


def test_invalid_empty_corrupt_and_oversized_image_uploads(tmp_path: Path) -> None:
    """Invalid extensions, empty files, corrupt payloads, and oversized images must be rejected."""
    ckpt = tmp_path / "best.pt"
    ckpt.write_bytes(b"fake-weights")

    settings = Settings(
        _env_file=None,
        internal_api_key="test-internal-key",
        fabric_defect_model_path=str(ckpt),
        max_quality_image_size_mb=1,
    )
    app = create_app(settings)
    app.state.vision_service = FabricDefectVisionService(
        settings=settings,
        model_loader=lambda _: _FakeYoloModel(),
        max_image_size_bytes=512,
    )
    client = TestClient(app, headers={"X-Internal-API-Key": "test-internal-key"})

    # Unsupported extension
    bad_ext = client.post(
        "/api/v1/quality/inspect",
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert bad_ext.status_code == 400
    assert "unsupported image format" in bad_ext.json()["detail"].lower()

    # Empty image file
    empty_img = client.post(
        "/api/v1/quality/inspect",
        files={"file": ("empty.jpg", b"", "image/jpeg")},
    )
    assert empty_img.status_code == 400
    assert "empty" in empty_img.json()["detail"].lower()

    # Corrupt image bytes
    corrupt_img = client.post(
        "/api/v1/quality/inspect",
        files={"file": ("corrupt.jpg", b"not-actually-a-jpeg-image", "image/jpeg")},
    )
    assert corrupt_img.status_code == 400
    assert "corrupt" in corrupt_img.json()["detail"].lower()

    # Oversized image (> 512 bytes)
    big_img = client.post(
        "/api/v1/quality/inspect",
        files={"file": ("big.png", _make_image_bytes(fmt="PNG", size=(400, 400)), "image/png")},
    )
    assert big_img.status_code == 413

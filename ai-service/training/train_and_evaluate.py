"""Train and evaluate the baseline YOLO11n-seg fabric defect model."""

from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import time
import psutil
import torch
from ultralytics import YOLO
import yaml

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG_PATH = PROJECT_ROOT / "training" / "config.yaml"


def _extract_metrics(val_res, class_names: list[str]) -> dict:
    """Extract box and mask metrics from an Ultralytics validation result."""
    box = val_res.box
    seg = val_res.seg

    def _per_class(metric_obj) -> dict[str, dict[str, float]]:
        per_cls: dict[str, dict[str, float]] = {}
        ap50_list = getattr(metric_obj, "ap50", None)
        ap_list = getattr(metric_obj, "ap", None)
        p_list = getattr(metric_obj, "p", None)
        r_list = getattr(metric_obj, "r", None)
        for idx, name in enumerate(class_names):
            entry: dict[str, float] = {}
            if p_list is not None and idx < len(p_list):
                entry["precision"] = round(float(p_list[idx]), 4)
            if r_list is not None and idx < len(r_list):
                entry["recall"] = round(float(r_list[idx]), 4)
            if ap50_list is not None and idx < len(ap50_list):
                entry["map50"] = round(float(ap50_list[idx]), 4)
            if ap_list is not None and idx < len(ap_list):
                entry["map50_95"] = round(float(ap_list[idx]), 4)
            per_cls[name] = entry
        return per_cls

    cm = getattr(val_res, "confusion_matrix", None)
    cm_matrix = cm.matrix.tolist() if cm is not None and getattr(cm, "matrix", None) is not None else None

    return {
        "box": {
            "precision": round(float(box.mp), 4),
            "recall": round(float(box.mr), 4),
            "map50": round(float(box.map50), 4),
            "map50_95": round(float(box.map), 4),
            "per_class": _per_class(box),
        },
        "mask": {
            "precision": round(float(seg.mp), 4),
            "recall": round(float(seg.mr), 4),
            "map50": round(float(seg.map50), 4),
            "map50_95": round(float(seg.map), 4),
            "per_class": _per_class(seg),
        },
        "speed_ms": {k: round(float(v), 2) for k, v in (val_res.speed or {}).items()},
        "confusion_matrix_raw": cm_matrix,
    }


def collect_hardware_info() -> dict:
    """Record actual hardware environment used for training."""
    cuda_ok = torch.cuda.is_available()
    gpu_name = torch.cuda.get_device_name(0) if cuda_ok else None
    vram_gb = (
        round(torch.cuda.get_device_properties(0).total_memory / (1024**3), 2)
        if cuda_ok
        else None
    )
    return {
        "torch_version": torch.__version__,
        "cuda_available": cuda_ok,
        "device_selected": "0" if cuda_ok else "cpu",
        "gpu_name": gpu_name,
        "gpu_vram_gb": vram_gb,
        "cpu_logical_cores": os.cpu_count(),
        "system_ram_gb": round(psutil.virtual_memory().total / (1024**3), 2),
    }


def train_and_evaluate(config_path: Path = DEFAULT_CONFIG_PATH) -> dict:
    """Train YOLO11n-seg on the prepared dataset and evaluate on valid and test splits."""
    with config_path.open("r", encoding="utf-8") as f:
        cfg = yaml.safe_load(f)

    ds_cfg = cfg["dataset"]
    model_cfg = cfg["model"]
    train_cfg = cfg["training"]
    art_cfg = cfg["artifacts"]

    data_yaml = PROJECT_ROOT / ds_cfg["processed_dir"] / "data.yaml"
    if not data_yaml.is_file():
        raise FileNotFoundError(
            f"Processed data.yaml not found at {data_yaml}. Run training/prepare_dataset.py first."
        )

    hw = collect_hardware_info()
    device = hw["device_selected"]
    class_names = list(ds_cfg["class_names"])

    runs_dir = PROJECT_ROOT / art_cfg["runs_dir"]
    run_name = art_cfg["run_name"]
    run_dir = runs_dir / run_name
    if run_dir.exists():
        shutil.rmtree(run_dir)

    ckpt_out_dir = PROJECT_ROOT / art_cfg["checkpoint_output_dir"]
    ckpt_out_dir.mkdir(parents=True, exist_ok=True)
    eval_out_dir = PROJECT_ROOT / art_cfg["evaluation_output_dir"]
    eval_out_dir.mkdir(parents=True, exist_ok=True)

    print("Hardware:", json.dumps(hw, indent=2))
    raw_weights = Path(model_cfg["pretrained_weights"])
    resolved_weights = raw_weights if raw_weights.is_absolute() else (PROJECT_ROOT / raw_weights)
    model_source = str(resolved_weights) if resolved_weights.is_file() else str(model_cfg["pretrained_weights"])
    model = YOLO(model_source)

    t0 = time.perf_counter()
    model.train(
        data=str(data_yaml),
        epochs=int(train_cfg["epochs"]),
        patience=int(train_cfg["patience"]),
        batch=int(train_cfg["batch"]),
        imgsz=int(model_cfg["imgsz"]),
        device=device,
        workers=int(train_cfg["workers"]),
        optimizer=str(train_cfg["optimizer"]),
        lr0=float(train_cfg["lr0"]),
        lrf=float(train_cfg["lrf"]),
        weight_decay=float(train_cfg["weight_decay"]),
        amp=bool(train_cfg["amp"]) if hw["cuda_available"] else False,
        cache=bool(train_cfg["cache"]),
        seed=int(train_cfg["seed"]),
        deterministic=bool(train_cfg["deterministic"]),
        hsv_h=float(train_cfg["hsv_h"]),
        hsv_s=float(train_cfg["hsv_s"]),
        hsv_v=float(train_cfg["hsv_v"]),
        degrees=float(train_cfg["degrees"]),
        translate=float(train_cfg["translate"]),
        scale=float(train_cfg["scale"]),
        shear=float(train_cfg["shear"]),
        perspective=float(train_cfg["perspective"]),
        flipud=float(train_cfg["flipud"]),
        fliplr=float(train_cfg["fliplr"]),
        mosaic=float(train_cfg["mosaic"]),
        mixup=float(train_cfg["mixup"]),
        copy_paste=float(train_cfg["copy_paste"]),
        erasing=float(train_cfg["erasing"]),
        project=str(runs_dir),
        name=run_name,
        exist_ok=True,
        plots=True,
    )
    train_duration_sec = round(time.perf_counter() - t0, 2)

    trained_best = run_dir / "weights" / "best.pt"
    if not trained_best.is_file():
        raise FileNotFoundError(f"Expected best checkpoint missing at {trained_best}")

    final_ckpt_path = ckpt_out_dir / art_cfg["checkpoint_filename"]
    shutil.copy2(trained_best, final_ckpt_path)
    shutil.copy2(config_path, ckpt_out_dir / "training_config.yaml")

    # Copy training plots
    for plot_name in (
        "results.png",
        "results.csv",
        "confusion_matrix.png",
        "confusion_matrix_normalized.png",
        "BoxPR_curve.png",
        "MaskPR_curve.png",
        "BoxF1_curve.png",
        "MaskF1_curve.png",
    ):
        src_plot = run_dir / plot_name
        if src_plot.is_file():
            shutil.copy2(src_plot, eval_out_dir / f"train_val_{plot_name}")

    best_model = YOLO(str(final_ckpt_path))
    val_eval_dir = runs_dir / f"{run_name}_val_eval"
    test_eval_dir = runs_dir / f"{run_name}_test_eval"
    for d in (val_eval_dir, test_eval_dir):
        if d.exists():
            shutil.rmtree(d)

    val_res = best_model.val(
        data=str(data_yaml),
        split="val",
        imgsz=int(model_cfg["imgsz"]),
        batch=int(train_cfg["batch"]),
        device=device,
        project=str(runs_dir),
        name=val_eval_dir.name,
        plots=True,
    )
    test_res = best_model.val(
        data=str(data_yaml),
        split="test",
        imgsz=int(model_cfg["imgsz"]),
        batch=int(train_cfg["batch"]),
        device=device,
        project=str(runs_dir),
        name=test_eval_dir.name,
        plots=True,
    )

    for prefix, eval_dir in (("val", val_eval_dir), ("test", test_eval_dir)):
        for plot_name in (
            "confusion_matrix.png",
            "confusion_matrix_normalized.png",
            "BoxPR_curve.png",
            "MaskPR_curve.png",
            "BoxF1_curve.png",
            "MaskF1_curve.png",
        ):
            src_plot = eval_dir / plot_name
            if src_plot.is_file():
                shutil.copy2(src_plot, eval_out_dir / f"{prefix}_{plot_name}")

    summary = {
        "hardware": hw,
        "model": model_cfg,
        "training_duration_seconds": train_duration_sec,
        "checkpoint_path": str(final_ckpt_path.relative_to(PROJECT_ROOT)),
        "validation": _extract_metrics(val_res, class_names),
        "test": _extract_metrics(test_res, class_names),
    }

    metrics_path = ckpt_out_dir / "evaluation_metrics.json"
    with metrics_path.open("w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)

    print("\n=== TRAINING & EVALUATION SUMMARY ===")
    print(json.dumps(summary, indent=2))
    return summary


if __name__ == "__main__":
    train_and_evaluate()

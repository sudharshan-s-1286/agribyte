"""Sequential Phase 4.1 GPU experiments (Experiment A: YOLO11n-seg, Experiment B: YOLO11s-seg).

Preserves the original baseline checkpoint (app/models/fabric_defect/best.pt),
stores each experiment in its own directory, compares strictly on validation
metrics, and evaluates only the selected winner on the untouched test set.
"""

from __future__ import annotations

import argparse
import gc
import json
import os
from pathlib import Path
import shutil
import subprocess
import time
import psutil
import torch
from ultralytics import YOLO

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_YAML = PROJECT_ROOT / "data" / "processed" / "fabric_defect" / "data.yaml"
BASELINE_BEST_PT = PROJECT_ROOT / "app" / "models" / "fabric_defect" / "best.pt"
BASELINE_METRICS_JSON = PROJECT_ROOT / "app" / "models" / "fabric_defect" / "evaluation_metrics.json"
RUNS_DIR = PROJECT_ROOT / "runs" / "fabric_defect"
MODELS_ROOT = PROJECT_ROOT / "app" / "models" / "fabric_defect"
REPORTS_ARTIFACTS_DIR = PROJECT_ROOT / "reports" / "phase-04.1-artifacts"

CLASS_NAMES = [
    "Needle Mark Defect",
    "hole Defect",
    "missing yarn Defect",
    "stain Defect",
]


def query_nvidia_smi() -> dict:
    """Query GPU temperature, VRAM usage, and power draw via nvidia-smi."""
    try:
        out = subprocess.check_output(
            [
                "nvidia-smi",
                "--query-gpu=name,temperature.gpu,memory.used,memory.total,utilization.gpu",
                "--format=csv,noheader,nounits",
            ],
            text=True,
            timeout=10,
        ).strip()
        parts = [p.strip() for p in out.splitlines()[0].split(",")]
        return {
            "gpu_name": parts[0],
            "temperature_c": int(parts[1]),
            "vram_used_mb": int(parts[2]),
            "vram_total_mb": int(parts[3]),
            "gpu_util_percent": int(parts[4]),
        }
    except Exception as exc:
        return {"error": str(exc)}


def collect_system_snapshot() -> dict:
    """Capture CUDA, RAM, and GPU telemetry."""
    vm = psutil.virtual_memory()
    return {
        "torch_version": torch.__version__,
        "cuda_available": torch.cuda.is_available(),
        "cpu_logical_cores": os.cpu_count(),
        "ram_total_gb": round(vm.total / (1024**3), 2),
        "ram_available_gb": round(vm.available / (1024**3), 2),
        "nvidia_smi": query_nvidia_smi(),
    }


def _extract_metrics(val_res) -> dict:
    box = val_res.box
    seg = val_res.seg

    def _per_class(metric_obj) -> dict[str, dict[str, float]]:
        per_cls: dict[str, dict[str, float]] = {}
        p_list = getattr(metric_obj, "p", None)
        r_list = getattr(metric_obj, "r", None)
        ap50_list = getattr(metric_obj, "ap50", None)
        ap_list = getattr(metric_obj, "ap", None)
        for idx, name in enumerate(CLASS_NAMES):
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


def _is_cuda_oom(exc: BaseException) -> bool:
    msg = str(exc).lower()
    return "out of memory" in msg or "cuda error: out of memory" in msg


def _cleanup_gpu() -> None:
    gc.collect()
    if torch.cuda.is_available() and torch.cuda.is_initialized():
        torch.cuda.empty_cache()


def run_experiment(
    exp_key: str,
    architecture: str,
    init_weights: Path,
    epochs: int,
    prior_epochs: int,
    patience: int,
    batch_candidates: list[int],
    lr0: float,
    cos_lr: bool,
    seed: int = 42,
) -> dict:
    """Run one training experiment sequentially with automatic CUDA OOM batch-size fallback."""
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA GPU is required for Phase 4.1 local training.")
    if not DATA_YAML.is_file():
        raise FileNotFoundError(f"Dataset YAML missing: {DATA_YAML}")
    if not init_weights.is_file():
        raise FileNotFoundError(f"Initial weights missing: {init_weights}")

    exp_run_dir = RUNS_DIR / exp_key
    exp_model_dir = MODELS_ROOT / exp_key
    exp_model_dir.mkdir(parents=True, exist_ok=True)
    REPORTS_ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)

    pre_snapshot = collect_system_snapshot()
    used_batch = None
    oom_events: list[str] = []
    peak_vram_mb = 0.0
    t0 = time.perf_counter()

    for batch_size in batch_candidates:
        if exp_run_dir.exists():
            shutil.rmtree(exp_run_dir)
        _cleanup_gpu()
        torch.cuda.init()
        torch.cuda.reset_peak_memory_stats(0)

        try:
            print(f"[{exp_key}] Starting {architecture} from {init_weights} | epochs={epochs} | batch={batch_size}")
            model = YOLO(str(init_weights))
            model.train(
                data=str(DATA_YAML),
                epochs=epochs,
                patience=patience,
                batch=batch_size,
                imgsz=640,
                device="0",
                workers=2,
                optimizer="AdamW",
                lr0=lr0,
                lrf=0.01,
                cos_lr=cos_lr,
                weight_decay=0.0005,
                amp=True,
                cache=False,
                seed=seed,
                deterministic=True,
                hsv_h=0.01,
                hsv_s=0.2,
                hsv_v=0.2,
                degrees=10.0,
                translate=0.05,
                scale=0.15,
                shear=0.0,
                perspective=0.0,
                flipud=0.5,
                fliplr=0.5,
                mosaic=0.3,
                mixup=0.0,
                copy_paste=0.0,
                erasing=0.0,
                project=str(RUNS_DIR),
                name=exp_key,
                exist_ok=True,
                plots=True,
            )
            used_batch = batch_size
            peak_vram_mb = round(torch.cuda.max_memory_allocated(0) / (1024**2), 2)
            del model
            _cleanup_gpu()
            break
        except RuntimeError as exc:
            if _is_cuda_oom(exc) and batch_size != batch_candidates[-1]:
                oom_events.append(f"CUDA OOM at batch={batch_size}: {exc}")
                print(f"[{exp_key}] CUDA OOM at batch={batch_size}, retrying smaller batch...")
                _cleanup_gpu()
                continue
            raise

    if used_batch is None:
        raise RuntimeError(f"[{exp_key}] Failed across all batch candidates: {batch_candidates}")

    train_duration_sec = round(time.perf_counter() - t0, 2)
    post_train_snapshot = collect_system_snapshot()

    trained_best = exp_run_dir / "weights" / "best.pt"
    if not trained_best.is_file():
        raise FileNotFoundError(f"Trained best.pt missing at {trained_best}")

    saved_ckpt = exp_model_dir / "best.pt"
    shutil.copy2(trained_best, saved_ckpt)

    # Read actual epochs completed from results.csv
    results_csv = exp_run_dir / "results.csv"
    epochs_completed = 0
    if results_csv.is_file():
        lines = [ln for ln in results_csv.read_text(encoding="utf-8").splitlines() if ln.strip()]
        epochs_completed = max(0, len(lines) - 1)
        shutil.copy2(results_csv, REPORTS_ARTIFACTS_DIR / f"{exp_key}_results.csv")

    for plot_name in ("results.png", "confusion_matrix.png", "confusion_matrix_normalized.png", "BoxPR_curve.png", "MaskPR_curve.png"):
        src_p = exp_run_dir / plot_name
        if src_p.is_file():
            shutil.copy2(src_p, REPORTS_ARTIFACTS_DIR / f"{exp_key}_{plot_name}")

    # Evaluate strictly on VALIDATION set for experiment comparison
    val_eval_dir = RUNS_DIR / f"{exp_key}_val_eval"
    if val_eval_dir.exists():
        shutil.rmtree(val_eval_dir)

    best_model = YOLO(str(saved_ckpt))
    val_res = best_model.val(
        data=str(DATA_YAML),
        split="val",
        imgsz=640,
        batch=used_batch,
        device="0",
        project=str(RUNS_DIR),
        name=val_eval_dir.name,
        plots=True,
    )
    val_metrics = _extract_metrics(val_res)
    del best_model
    _cleanup_gpu()

    result = {
        "experiment": exp_key,
        "architecture": architecture,
        "init_weights": str(init_weights.relative_to(PROJECT_ROOT)),
        "checkpoint_path": str(saved_ckpt.relative_to(PROJECT_ROOT)),
        "prior_epochs": prior_epochs,
        "target_new_epochs": epochs,
        "epochs_completed_this_run": epochs_completed,
        "cumulative_epochs": prior_epochs + epochs_completed,
        "early_stopped": epochs_completed < epochs,
        "patience": patience,
        "batch_size_used": used_batch,
        "oom_fallback_events": oom_events,
        "lr0": lr0,
        "cos_lr": cos_lr,
        "seed": seed,
        "amp": True,
        "training_duration_seconds": train_duration_sec,
        "peak_torch_vram_allocated_mb": peak_vram_mb,
        "hardware_before": pre_snapshot,
        "hardware_after": post_train_snapshot,
        "validation": val_metrics,
    }

    with (exp_model_dir / "val_metrics.json").open("w", encoding="utf-8") as f:
        json.dump(result, f, indent=2)

    print(f"[{exp_key}] Validation summary:", json.dumps(val_metrics, indent=2))
    return result


def evaluate_winner_on_test(selected_exp: str, checkpoint_path: Path, batch_size: int) -> dict:
    """Evaluate the single winning checkpoint on the untouched test split."""
    test_eval_dir = RUNS_DIR / f"{selected_exp}_test_eval"
    if test_eval_dir.exists():
        shutil.rmtree(test_eval_dir)

    REPORTS_ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    _cleanup_gpu()

    model = YOLO(str(checkpoint_path))
    test_res = model.val(
        data=str(DATA_YAML),
        split="test",
        imgsz=640,
        batch=batch_size,
        device="0",
        project=str(RUNS_DIR),
        name=test_eval_dir.name,
        plots=True,
    )
    test_metrics = _extract_metrics(test_res)
    del model
    _cleanup_gpu()

    for plot_name in (
        "confusion_matrix.png",
        "confusion_matrix_normalized.png",
        "BoxPR_curve.png",
        "MaskPR_curve.png",
        "BoxF1_curve.png",
        "MaskF1_curve.png",
    ):
        src_p = test_eval_dir / plot_name
        if src_p.is_file():
            shutil.copy2(src_p, REPORTS_ARTIFACTS_DIR / f"winner_{selected_exp}_test_{plot_name}")

    out = {
        "selected_experiment": selected_exp,
        "checkpoint_path": str(checkpoint_path.relative_to(PROJECT_ROOT)),
        "test": test_metrics,
        "hardware_post_test": collect_system_snapshot(),
    }
    with (MODELS_ROOT / "phase41_winner_test_metrics.json").open("w", encoding="utf-8") as f:
        json.dump(out, f, indent=2)

    print("[WINNER TEST EVAL]", json.dumps(out, indent=2))
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Phase 4.1 sequential fabric defect experiments.")
    parser.add_argument("--step", choices=["exp_a", "exp_b", "eval_winner"], required=True)
    parser.add_argument("--winner-exp", default="")
    parser.add_argument("--winner-ckpt", default="")
    parser.add_argument("--winner-batch", type=int, default=4)
    args = parser.parse_args()

    if args.step == "exp_a":
        # Continue from baseline best.pt (30 prior epochs + up to 70 new epochs = 100 cumulative)
        run_experiment(
            exp_key="exp_a_yolo11n_seg",
            architecture="YOLO11n-seg",
            init_weights=BASELINE_BEST_PT,
            epochs=70,
            prior_epochs=30,
            patience=20,
            batch_candidates=[8, 4, 2],
            lr0=0.001,
            cos_lr=True,
            seed=42,
        )
    elif args.step == "exp_b":
        # Train pretrained YOLO11s-seg up to 100 epochs with conservative batch 4 -> 2 fallback
        run_experiment(
            exp_key="exp_b_yolo11s_seg",
            architecture="YOLO11s-seg",
            init_weights=PROJECT_ROOT / "training" / "yolo11s-seg.pt",
            epochs=100,
            prior_epochs=0,
            patience=20,
            batch_candidates=[4, 2],
            lr0=0.0015,
            cos_lr=True,
            seed=42,
        )
    elif args.step == "eval_winner":
        if not args.winner_exp or not args.winner_ckpt:
            raise ValueError("--winner-exp and --winner-ckpt are required for eval_winner")
        evaluate_winner_on_test(
            selected_exp=args.winner_exp,
            checkpoint_path=PROJECT_ROOT / args.winner_ckpt,
            batch_size=args.winner_batch,
        )


if __name__ == "__main__":
    main()

"""Prepare a reproducible, leak-free, group-stratified train/valid/test dataset split.

Keeps the original E:\\fabric dataset completely untouched and writes processed
splits to data/processed/fabric_defect/ with a split manifest and data.yaml.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
import json
from pathlib import Path
import random
import shutil
import yaml

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG_PATH = PROJECT_ROOT / "training" / "config.yaml"
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".webp", ".tif", ".tiff"}


@dataclass(frozen=True)
class SampleItem:
    split_origin: str
    image_path: Path
    label_path: Path
    base_stem: str
    classes: tuple[int, ...]


def extract_base_stem(filename: str) -> str:
    """Group Roboflow-exported variants (e.g., <orig>_jpg.rf.<hash>.jpg) by original stem."""
    if ".rf." in filename:
        return filename.split(".rf.", 1)[0]
    return Path(filename).stem


def parse_label_classes(label_path: Path) -> tuple[int, ...]:
    """Read unique class IDs present in a YOLO label file."""
    text = label_path.read_text(encoding="utf-8", errors="replace").strip()
    if not text:
        return ()
    classes: set[int] = set()
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        classes.add(int(stripped.split()[0]))
    return tuple(sorted(classes))


def collect_samples(source_dir: Path) -> list[SampleItem]:
    """Collect all image/label pairs across existing source splits without modifying them."""
    samples: list[SampleItem] = []
    for origin in ("train", "valid", "test"):
        img_dir = source_dir / origin / "images"
        lbl_dir = source_dir / origin / "labels"
        if not img_dir.is_dir() or not lbl_dir.is_dir():
            raise FileNotFoundError(f"Missing expected split directory: {img_dir} or {lbl_dir}")

        for img_path in sorted(img_dir.iterdir()):
            if not img_path.is_file() or img_path.suffix.lower() not in IMAGE_EXTS:
                continue
            lbl_path = lbl_dir / f"{img_path.stem}.txt"
            if not lbl_path.is_file():
                raise FileNotFoundError(f"Missing label file for {img_path}")
            samples.append(
                SampleItem(
                    split_origin=origin,
                    image_path=img_path,
                    label_path=lbl_path,
                    base_stem=extract_base_stem(img_path.name),
                    classes=parse_label_classes(lbl_path),
                )
            )
    return samples


def assign_group_splits(
    samples: list[SampleItem],
    train_ratio: float,
    val_ratio: float,
    test_ratio: float,
    seed: int,
) -> dict[str, list[SampleItem]]:
    """Assign entire base_stem groups to train/valid/test stratified by rarest class per group."""
    if abs((train_ratio + val_ratio + test_ratio) - 1.0) > 1e-6:
        raise ValueError("Split ratios must sum to 1.0")

    groups_by_stem: dict[str, list[SampleItem]] = defaultdict(list)
    for item in samples:
        groups_by_stem[item.base_stem].append(item)

    class_freq = Counter(c for s in samples for c in s.classes)
    rng = random.Random(seed)

    # Bucket each base_stem group by its rarest class (or -1 for background-only groups)
    strata: dict[int, list[tuple[str, list[SampleItem]]]] = defaultdict(list)
    for stem, items in sorted(groups_by_stem.items()):
        group_classes = [c for it in items for c in it.classes]
        stratum_key = min(group_classes, key=lambda c: class_freq[c]) if group_classes else -1
        strata[stratum_key].append((stem, items))

    # Process rarest class strata first so multi-label groups don't starve rare classes
    ordered_keys = sorted(
        strata.keys(),
        key=lambda k: (10**9 if k == -1 else class_freq[k], k),
    )

    assigned: dict[str, list[SampleItem]] = {"train": [], "valid": [], "test": []}
    ratios = {"train": train_ratio, "valid": val_ratio, "test": test_ratio}

    for key in ordered_keys:
        bucket = strata[key]
        rng.shuffle(bucket)
        stratum_total = sum(len(items) for _, items in bucket)
        stratum_counts = Counter({"train": 0, "valid": 0, "test": 0})
        stratum_targets = {sp: stratum_total * r for sp, r in ratios.items()}

        for _, items in bucket:
            chosen = min(
                ("train", "valid", "test"),
                key=lambda sp: (
                    (stratum_counts[sp] + len(items) - stratum_targets[sp])
                    / max(stratum_targets[sp], 1.0)
                ),
            )
            assigned[chosen].extend(items)
            stratum_counts[chosen] += len(items)

    return assigned


def prepare_dataset(config_path: Path = DEFAULT_CONFIG_PATH) -> Path:
    """Create processed dataset directory with zero cross-split leakage."""
    with config_path.open("r", encoding="utf-8") as f:
        cfg = yaml.safe_load(f)

    ds_cfg = cfg["dataset"]
    source_dir = Path(ds_cfg["source_dir"])
    processed_dir = PROJECT_ROOT / ds_cfg["processed_dir"]
    ratios = ds_cfg["split_ratios"]
    seed = int(ds_cfg["seed"])
    class_names = list(ds_cfg["class_names"])

    samples = collect_samples(source_dir)
    splits = assign_group_splits(
        samples=samples,
        train_ratio=float(ratios["train"]),
        val_ratio=float(ratios["val"]),
        test_ratio=float(ratios["test"]),
        seed=seed,
    )

    # Verify zero base_stem overlap across splits
    stems_by_split = {
        sp: {it.base_stem for it in items} for sp, items in splits.items()
    }
    assert not (stems_by_split["train"] & stems_by_split["valid"]), "Leakage train/valid!"
    assert not (stems_by_split["train"] & stems_by_split["test"]), "Leakage train/test!"
    assert not (stems_by_split["valid"] & stems_by_split["test"]), "Leakage valid/test!"

    if processed_dir.exists():
        shutil.rmtree(processed_dir)

    manifest: dict[str, dict] = {"seed": seed, "source_dir": str(source_dir), "splits": {}}
    for split_name, items in splits.items():
        img_out = processed_dir / split_name / "images"
        lbl_out = processed_dir / split_name / "labels"
        img_out.mkdir(parents=True, exist_ok=True)
        lbl_out.mkdir(parents=True, exist_ok=True)

        cls_img_counts = Counter()
        empty_count = 0
        for item in items:
            shutil.copy2(item.image_path, img_out / item.image_path.name)
            shutil.copy2(item.label_path, lbl_out / item.label_path.name)
            if not item.classes:
                empty_count += 1
            for cid in item.classes:
                cls_img_counts[cid] += 1

        manifest["splits"][split_name] = {
            "images": len(items),
            "unique_base_stems": len(stems_by_split[split_name]),
            "empty_background_images": empty_count,
            "class_image_counts": {class_names[k]: cls_img_counts[k] for k in range(len(class_names))},
        }

    data_yaml = {
        "path": str(processed_dir.resolve()),
        "train": "train/images",
        "val": "valid/images",
        "test": "test/images",
        "nc": len(class_names),
        "names": class_names,
    }
    with (processed_dir / "data.yaml").open("w", encoding="utf-8") as f:
        yaml.safe_dump(data_yaml, f, sort_keys=False)

    with (processed_dir / "split_manifest.json").open("w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    print(f"Prepared leak-free dataset at: {processed_dir}")
    print(json.dumps(manifest, indent=2))
    return processed_dir


if __name__ == "__main__":
    prepare_dataset()

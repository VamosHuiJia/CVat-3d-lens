#!/usr/bin/env python3
"""Build browser projection constants locally from VF calib files.

The output stays in the local CVAT installation. It contains no images, point
clouds, annotations, frame timestamps, or ground truth.
"""
from __future__ import annotations

import argparse
import json
import math
import re
from pathlib import Path


def invert_rigid(matrix: list[list[float]]) -> list[list[float]]:
    rotation = [[matrix[j][i] for j in range(3)] for i in range(3)]
    position = [-sum(rotation[i][j] * matrix[j][3] for j in range(3)) for i in range(3)]
    return [rotation[0] + [position[0]], rotation[1] + [position[1]], rotation[2] + [position[2]]]


def max_radius2(distortion: list[float], search_to: float = 1e4) -> float | None:
    k1, k2, k3 = distortion[0], distortion[1], distortion[4]

    def slope(radius2: float) -> float:
        return 1 + 3 * k1 * radius2 + 5 * k2 * radius2**2 + 7 * k3 * radius2**3

    qa, qb, qc = 21 * k3, 10 * k2, 3 * k1
    if qa:
        discriminant = qb * qb - 4 * qa * qc
        critical = [] if discriminant < 0 else [
            (-qb - math.sqrt(discriminant)) / (2 * qa),
            (-qb + math.sqrt(discriminant)) / (2 * qa),
        ]
    else:
        critical = [-qc / qb] if qb else []
    low = 0.0
    for high in sorted({value for value in critical if 0 < value < search_to} | {search_to}):
        if slope(high) <= 1e-12:
            for _ in range(100):
                middle = (low + high) / 2
                if slope(middle) > 1e-12:
                    low = middle
                else:
                    high = middle
            return low
        low = high
    return None


def build_cameras(source: dict) -> dict:
    width, height = source.get("meta_info", {}).get("image_size", [1920, 1020])
    cameras = {}
    for name, values in source["calib"].items():
        if name not in {"cam01", "cam03", "cam05", "cam06", "cam07", "cam08", "cam09"}:
            continue
        distortion = (list(values.get("distortion") or []) + [0.0] * 5)[:5]
        cameras[name] = {
            "T": invert_rigid(values["cam_to_velo"]),
            "K": values["cam_intrinsic"],
            "D": distortion,
            "size": [width, height],
            "r2max": max_radius2(distortion),
        }
    if len(cameras) != 7:
        raise ValueError(f"Expected 7 cameras, found {len(cameras)}")
    return cameras


def build(data_dir: Path, task_manifest: Path | None = None) -> dict:
    sequences: dict[str, dict] = {}
    for sequence in range(1, 6):
        path = data_dir / f"sequence_{sequence:02d}" / "calib.json"
        if not path.is_file():
            raise SystemExit(f"Missing local calibration file: {path}")
        sequences[f"{sequence:02d}"] = build_cameras(json.loads(path.read_text(encoding="utf-8")))
    result = {"schema": 1, "name": "x-trái · y-dưới · z-ra màn hình", "coordinateSystem": "left-down-out", "sequences": sequences, "tasks": {}}
    if task_manifest is not None:
        manifest = json.loads(task_manifest.read_text(encoding="utf-8"))
        for task_id, config in manifest["tasks"].items():
            if not str(task_id).isdigit():
                raise ValueError(f"Invalid CVAT task ID: {task_id}")
            path = (task_manifest.parent / config["calibration"]).resolve()
            source = json.loads(path.read_text(encoding="utf-8"))
            task_sequences = {
                key[1:]: build_cameras(values) for key, values in source.items()
                if re.fullmatch(r"s\d{2}", key)
            }
            if not task_sequences:
                raise ValueError(f"No sequence calibration in {path}")
            result["tasks"][str(task_id)] = {"name": config["name"], "sequences": task_sequences}
            if "coordinateSystem" in config:
                result["tasks"][str(task_id)]["coordinateSystem"] = config["coordinateSystem"]
    return result


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("data_dir", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--task-calibrations", type=Path)
    arguments = parser.parse_args()
    output = build(arguments.data_dir.resolve(), arguments.task_calibrations)
    arguments.output.parent.mkdir(parents=True, exist_ok=True)
    arguments.output.write_text(json.dumps(output, separators=(",", ":")), encoding="utf-8")
    # Nginx's unprivileged worker reads this bind-mounted file. It is still
    # available only through the local CVAT deployment.
    arguments.output.chmod(0o644)
    print(f"Built local camera projection constants: 5 default sequences, {len(output['tasks'])} task profiles.")


if __name__ == "__main__":
    main()

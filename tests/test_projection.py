"""Check that the same sequence name can use different LiDAR axes per task."""
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from build_projection import build


def calibration(transform):
    return {"meta_info": {"image_size": [200, 100]}, "calib": {
        name: {"cam_to_velo": transform,
               "cam_intrinsic": [[100, 0, 100], [0, 100, 50], [0, 0, 1]]}
        for name in ("cam01", "cam03", "cam05", "cam06", "cam07", "cam08", "cam09")
    }}


class ProjectionProfiles(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        identity = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
        for index in range(1, 6):
            folder = self.root / f"sequence_{index:02d}"
            folder.mkdir()
            (folder / "calib.json").write_text(json.dumps(calibration(identity)))
        # Camera z forward maps onto the task's LiDAR x forward.
        task_axes = [[0, 0, 1, 1], [-1, 0, 0, 2], [0, -1, 0, 3], [0, 0, 0, 1]]
        (self.root / "task.json").write_text(json.dumps({"s01": calibration(task_axes)}))
        self.manifest = self.root / "task-calibrations.json"
        self.manifest.write_text(json.dumps({"tasks": {
            "89": {"name": "x-tren/y-trai/z-ra", "coordinateSystem": "up-left-out", "calibration": "task.json"}
        }}))

    def test_task_axes_are_inverted_independently(self):
        result = build(self.root, self.manifest)
        default = result["sequences"]["01"]["cam01"]["T"]
        task = result["tasks"]["89"]["sequences"]["01"]["cam01"]["T"]
        # Camera (2, 4, 10) -> LiDAR (11, 0, -1); invert to recover camera.
        recovered = [sum(row[i] * [11, 0, -1][i] for i in range(3)) + row[3] for row in task]
        self.assertEqual(recovered, [2, 4, 10])
        self.assertEqual(default, [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]])
        self.assertNotIn("02", result["tasks"]["89"]["sequences"])
        self.assertEqual(result["coordinateSystem"], "left-down-out")
        self.assertEqual(result["tasks"]["89"]["coordinateSystem"], "up-left-out")

    def test_old_install_without_manifest_still_builds(self):
        result = build(self.root)
        self.assertEqual(len(result["sequences"]), 5)
        self.assertEqual(result["tasks"], {})

    def test_missing_calibration_fails_instead_of_reusing_default(self):
        (self.root / "task.json").unlink()
        with self.assertRaises(FileNotFoundError):
            build(self.root, self.manifest)

    def test_invalid_task_calibration_is_rejected(self):
        (self.root / "task.json").write_text('{}')
        with self.assertRaisesRegex(ValueError, 'No sequence calibration'):
            build(self.root, self.manifest)


if __name__ == '__main__':
    unittest.main()

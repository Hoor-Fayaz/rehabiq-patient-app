"""
End-to-end FastAPI backend verification for REHAB24-6 biomechanical correctness models
(Ex4 Leg Abduction, Ex5 Forward Lunge, Ex6 Squat) and original paper annotations.
"""

import math
import os
import tempfile
import unittest

_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp_db.name}"

from fastapi.testclient import TestClient  # noqa: E402
from backend.app.main import app, Base, engine, SessionLocal, seed_initial_database  # noqa: E402


def _build_test_sequence(exercise: str, valid_length: int = 75):
    base = [
        [0.0, -1.25, 0.0],
        [0.04, -1.3, 0.0],
        [-0.04, -1.3, 0.0],
        [0.09, -1.26, 0.0],
        [-0.09, -1.26, 0.0],
        [0.24, -1.0, 0.0],
        [-0.24, -1.0, 0.0],
        [0.32, -0.52, 0.0],
        [-0.32, -0.52, 0.0],
        [0.34, -0.08, 0.0],
        [-0.34, -0.08, 0.0],
        [0.16, 0.0, 0.0],
        [-0.16, 0.0, 0.0],
        [0.18, 0.72, 0.0],
        [-0.18, 0.72, 0.0],
        [0.19, 1.42, 0.0],
        [-0.19, 1.42, 0.0],
    ]
    seq = [[0.0] * 68 for _ in range(144)]
    mask = [False] * 144
    for t in range(valid_length):
        mask[t] = True
        ph = math.sin(math.pi * t / (valid_length - 1))
        row = []
        for j in range(17):
            x, y, z = base[j]
            if exercise == "Leg_Abduction":
                r = 40.0 * math.pi * ph / 180.0
                if j == 13:
                    x, y = 0.16 + 0.72 * math.sin(r), 0.72 * math.cos(r)
                elif j == 15:
                    x, y = 0.16 + 1.42 * math.sin(r), 1.42 * math.cos(r)
            elif exercise == "Squat":
                if j in (13, 14):
                    y, z = 0.72 - 0.32 * ph, -0.35 * ph
                elif j in (15, 16):
                    y = 1.42 - 0.52 * ph
                elif j in (5, 6):
                    z = -0.14 * ph
            elif exercise == "Forward_Lunge":
                if j == 13:
                    x, y, z = 0.24 + 0.12 * ph, 0.72 - 0.22 * ph, -0.45 * ph
                elif j == 15:
                    x, y, z = 0.26 + 0.14 * ph, 1.42 - 0.35 * ph, -0.55 * ph
                elif j == 14:
                    x, y, z = -0.22 - 0.08 * ph, 0.72 + 0.12 * ph, 0.42 * ph
                elif j == 16:
                    x, y, z = -0.22 - 0.08 * ph, 1.42 - 0.18 * ph, 0.72 * ph
            row.extend([x, y, z, 0.95])
        seq[t] = row
    return seq, mask


class TestRehab246DeploymentBackend(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        Base.metadata.create_all(bind=engine)
        db = SessionLocal()
        try:
            seed_initial_database(db)
        finally:
            db.close()
        cls.client = TestClient(app)

    def test_01_manifest_and_paper_annotations(self) -> None:
        resp = self.client.get("/api/v1/ai/rehab246/manifest")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["version"], "rehab24_6_biomech_v1")
        self.assertEqual(set(data["exercises"].keys()), {"Forward_Lunge", "Leg_Abduction", "Squat"})
        self.assertEqual(data["paper_annotations"]["Leg_Abduction"]["paper_exercise_code"], "Ex4")
        self.assertEqual(data["paper_annotations"]["Forward_Lunge"]["paper_exercise_code"], "Ex5")
        self.assertEqual(data["paper_annotations"]["Squat"]["paper_exercise_code"], "Ex6")

    def test_02_predict_all_three_rehab246_exercises(self) -> None:
        expected_codes = {
            "Leg_Abduction": ("Ex4", 6),
            "Squat": ("Ex6", 7),
            "Forward_Lunge": ("Ex5", 9),
        }
        for ex, (paper_code, app_id) in expected_codes.items():
            seq, mask = _build_test_sequence(ex)
            resp = self.client.post(
                "/api/v1/ai/rehab246/predict",
                json={"exercise": ex, "pose_seq": seq, "valid_mask": mask, "backend": "json"},
            )
            self.assertEqual(resp.status_code, 200, resp.text)
            body = resp.json()
            self.assertEqual(body["exercise"], ex)
            self.assertEqual(body["paper_exercise_code"], paper_code)
            self.assertEqual(body["app_exercise_id"], app_id)
            self.assertEqual(body["prediction"], "correct")
            self.assertGreaterEqual(body["correctness_probability"], 0.5)
            self.assertFalse(body["is_clinically_validated"])

    def test_03_reject_invalid_exercise_and_shape(self) -> None:
        resp = self.client.post(
            "/api/v1/ai/rehab246/predict",
            json={"exercise": "Shoulder_Abduction", "pose_seq": [], "valid_mask": []},
        )
        self.assertEqual(resp.status_code, 400)


if __name__ == "__main__":
    unittest.main()

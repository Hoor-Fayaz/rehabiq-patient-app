"""
FastAPI Backend Tests for MobiPhysio v2 Deployment (E01, E03, E05, E07, E08)
"""

import json
import os
import unittest

from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.mobiphysio_v2_service import (
    MOBIPHYSIO_V2_PAPER_ANNOTATIONS,
    mobiphysio_v2_backend_service,
)

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PARITY_FIXTURES_PATH = os.path.join(
    PROJECT_ROOT,
    "src",
    "assets",
    "models",
    "mobiphysio_v2",
    "MobiPhysio_v2_Parity_Fixtures.json",
)


class TestMobiPhysioV2Deployment(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        with open(PARITY_FIXTURES_PATH, "r", encoding="utf-8") as f:
            cls.fixtures = json.load(f)

    def test_manifest_endpoint_returns_all_5_exercises_and_annotations(self):
        resp = self.client.get("/api/v1/ai/mobiphysio/v2/manifest")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["version"], "mobiphysio_biomech_v2")
        self.assertIn("exercises", data)
        self.assertIn("paper_annotations", data)
        expected_exercises = {
            "Shoulder_Abduction",
            "Shoulder_External_Rotation",
            "Shoulder_Circumduction",
            "Hip_Flexion",
            "Lumbar_Flexion",
        }
        self.assertEqual(set(data["exercises"].keys()), expected_exercises)
        self.assertEqual(set(data["paper_annotations"].keys()), expected_exercises)
        for ex in expected_exercises:
            self.assertTrue(data["exercises"][ex]["parity_checks"]["passed"])
            self.assertEqual(len(data["paper_annotations"][ex]["eaaq_primary_factors"]), 4)
            self.assertEqual(len(data["paper_annotations"][ex]["eaaq_control_factors"]), 3)

    def test_predict_endpoint_all_5_exercises_match_reference_parity(self):
        for ex_key, item in self.fixtures["exercises"].items():
            ref = item["reference"]
            resp = self.client.post(
                "/api/v1/ai/mobiphysio/v2/predict",
                json={
                    "exercise": ex_key,
                    "pose_sequence": item["pose_sequence"],
                    "timestamps_ms": item["timestamps_ms"],
                    "valid_ratio": item["valid_ratio"],
                },
            )
            self.assertEqual(resp.status_code, 200, msg=f"Failed for {ex_key}: {resp.text}")
            out = resp.json()
            self.assertEqual(out["exercise"], ex_key)
            self.assertEqual(out["paper_exercise_code"], ref["paper_exercise_code"])
            self.assertIn(out["prediction"], ("correct", "incorrect"))
            self.assertIn(out["predicted_label"], ("Correct", "Incorrect"))
            self.assertEqual(out["prediction"], ref["prediction"])
            self.assertAlmostEqual(
                out["correctness_probability"], ref["correctness_probability"], places=5
            )
            self.assertAlmostEqual(
                out["predicted_eaaq_score_0_100"], ref["predicted_eaaq_score_0_100"], places=2
            )
            self.assertEqual(
                set(out["eaaq_subscores"].keys()),
                {"PF1", "PF2", "PF3", "PF4", "CF1", "CF2", "CF3"},
            )
            self.assertFalse(out["is_clinically_validated"])

    def test_predict_accepts_app_exercise_id_and_paper_code(self):
        item = self.fixtures["exercises"]["Shoulder_Abduction"]
        # Lookup by app_exercise_id = 1
        resp_id = self.client.post(
            "/api/v1/ai/mobiphysio/v2/predict",
            json={
                "app_exercise_id": 1,
                "pose_sequence": item["pose_sequence"],
                "timestamps_ms": item["timestamps_ms"],
                "valid_ratio": item["valid_ratio"],
            },
        )
        self.assertEqual(resp_id.status_code, 200)
        self.assertEqual(resp_id.json()["exercise"], "Shoulder_Abduction")

        # Lookup by paper code E01
        resp_code = self.client.post(
            "/api/v1/ai/mobiphysio/v2/predict",
            json={
                "exercise": "E01",
                "pose_sequence": item["pose_sequence"],
                "timestamps_ms": item["timestamps_ms"],
                "valid_ratio": item["valid_ratio"],
            },
        )
        self.assertEqual(resp_code.status_code, 200)
        self.assertEqual(resp_code.json()["exercise"], "Shoulder_Abduction")

    def test_predict_rejects_unsupported_exercise_and_invalid_shape(self):
        item = self.fixtures["exercises"]["Hip_Flexion"]
        resp_unsup = self.client.post(
            "/api/v1/ai/mobiphysio/v2/predict",
            json={
                "app_exercise_id": 8,
                "pose_sequence": item["pose_sequence"],
                "timestamps_ms": item["timestamps_ms"],
            },
        )
        self.assertEqual(resp_unsup.status_code, 400)

        resp_short = self.client.post(
            "/api/v1/ai/mobiphysio/v2/predict",
            json={
                "exercise": "Hip_Flexion",
                "pose_sequence": item["pose_sequence"][:3],
                "timestamps_ms": item["timestamps_ms"][:3],
            },
        )
        self.assertEqual(resp_short.status_code, 400)


if __name__ == "__main__":
    unittest.main()

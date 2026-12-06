"""
Backend unit tests for Hip Abduction 50-degree default, LEFT/RIGHT/BOTH laterality
normalization, sequential bilateral session validation, and bilateral report summaries.

Uses in-memory / schema-level validation only — NEVER modifies `rehabiq_local.db`.
"""

import unittest
from types import SimpleNamespace

from fastapi import HTTPException

from backend.app.main import (
    _compute_bilateral_summary,
    _validate_assignment_laterality,
    _validate_session_working_side,
)
from backend.app.schemas import (
    CreateAssignmentInSchema,
    UpdateAssignmentInSchema,
)


class TestBilateralWorkflowBackend(unittest.TestCase):
    def test_both_option_normalizes_to_bilateral_and_preserves_left_right(self):
        c_both = CreateAssignmentInSchema(
            exercise_id=6,
            target_range=50.0,
            prescribed_sets=3,
            prescribed_reps=10,
            laterality="BOTH",
        )
        self.assertEqual(c_both.laterality, "BILATERAL")

        u_left = UpdateAssignmentInSchema(laterality="LEFT")
        self.assertEqual(u_left.laterality, "LEFT_ONLY")

        u_right = UpdateAssignmentInSchema(laterality="RIGHT_ONLY")
        self.assertEqual(u_right.laterality, "RIGHT_ONLY")

        u_both = UpdateAssignmentInSchema(laterality="both")
        self.assertEqual(u_both.laterality, "BILATERAL")

    def test_squat_rejects_single_side_and_accepts_bilateral(self):
        _validate_assignment_laterality(7, "BILATERAL")
        with self.assertRaises(HTTPException) as ctx:
            _validate_assignment_laterality(7, "LEFT_ONLY")
        self.assertEqual(ctx.exception.status_code, 422)

    def test_sequential_bilateral_session_accepts_left_and_right_metrics(self):
        # Sequential bilateral Hip Abduction session with left & right reps
        _validate_session_working_side(
            exercise_id=6,
            prescribed_laterality="BILATERAL",
            working_side="bilateral",
            metric_sides=["left", "left", "right", "right"],
        )

        # LEFT_ONLY still strictly blocks right-side metrics
        with self.assertRaises(HTTPException) as ctx:
            _validate_session_working_side(
                exercise_id=6,
                prescribed_laterality="LEFT_ONLY",
                working_side="left",
                metric_sides=["left", "right"],
            )
        self.assertEqual(ctx.exception.status_code, 422)

    def test_bilateral_summary_tracks_left_right_scores_and_set_completion(self):
        assignment = SimpleNamespace(
            exercise_id=6,
            prescribed_sets=2,
            prescribed_reps=2,
        )
        # Set 1: 2 left + 2 right (complete). Set 2: 2 left + 0 right (incomplete).
        reps = [
            SimpleNamespace(set_no=1, working_side="left", form_score=92.0),
            SimpleNamespace(set_no=1, working_side="left", form_score=94.0),
            SimpleNamespace(set_no=1, working_side="right", form_score=96.0),
            SimpleNamespace(set_no=1, working_side="right", form_score=98.0),
            SimpleNamespace(set_no=2, working_side="left", form_score=90.0),
            SimpleNamespace(set_no=2, working_side="left", form_score=92.0),
        ]
        summary = _compute_bilateral_summary(
            reps=reps,
            assignment=assignment,
            session_working_side="bilateral",
            session_sets_completed=1,
            session_rep_count=6,
        )
        self.assertTrue(summary["is_sequential_bilateral"])
        self.assertEqual(summary["left_reps"], 4)
        self.assertEqual(summary["right_reps"], 2)
        self.assertEqual(summary["left_mean_form_score"], 92.0)
        self.assertEqual(summary["right_mean_form_score"], 97.0)
        self.assertEqual(summary["completed_sets"], 1)  # Set 2 incomplete until right finishes
        self.assertEqual(summary["overall_bilateral_completion_pct"], 75)

    def test_legacy_left_only_session_remains_compatible(self):
        assignment = SimpleNamespace(
            exercise_id=6,
            prescribed_sets=3,
            prescribed_reps=10,
        )
        reps = [
            SimpleNamespace(set_no=1, working_side="left", form_score=95.0),
            SimpleNamespace(set_no=1, working_side="left", form_score=95.0),
        ]
        summary = _compute_bilateral_summary(
            reps=reps,
            assignment=assignment,
            session_working_side="left",
            session_sets_completed=1,
            session_rep_count=2,
        )
        self.assertFalse(summary["is_sequential_bilateral"])
        self.assertEqual(summary["left_reps"], 2)
        self.assertEqual(summary["right_reps"], 0)
        self.assertEqual(summary["left_mean_form_score"], 95.0)
        self.assertIsNone(summary["right_mean_form_score"])

    def test_end_to_end_bilateral_session_persistence_and_therapist_parity(self):
        """
        Verifies POST /api/v1/sessions persists 15 LEFT + 15 RIGHT (= 30 total)
        with unique metric_ids (no PK collision) and that patient & therapist
        reports return identical totals, completed sets, and repetition-weighted form score.
        """
        import os
        import shutil
        import tempfile
        from datetime import datetime, timedelta, timezone
        import jwt
        from fastapi.testclient import TestClient
        from sqlalchemy import create_engine
        from sqlalchemy.orm import sessionmaker
        from backend.app.main import app, get_db, JWT_SECRET, JWT_ALGORITHM
        from backend.app.migrations import upgrade_laterality_schema, upgrade_target_angle_schema
        from backend.app.models import ExerciseAssignmentModel

        def _make_token(sub: str, role: str) -> str:
            now_utc = datetime.now(timezone.utc)
            return jwt.encode(
                {"sub": sub, "role": role, "iat": now_utc, "exp": now_utc + timedelta(hours=1)},
                JWT_SECRET,
                algorithm=JWT_ALGORITHM,
            )

        tmp_dir = tempfile.mkdtemp(prefix="rehabiq_bilat_e2e_")
        tmp_db = os.path.join(tmp_dir, "test_bilat.db")
        src_db = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "rehabiq_local.db"))
        shutil.copy2(src_db, tmp_db)

        test_engine = create_engine(
            f"sqlite:///{tmp_db}", connect_args={"check_same_thread": False}
        )
        upgrade_laterality_schema(test_engine)
        upgrade_target_angle_schema(test_engine)
        TestSession = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)

        # Ensure assign-ayesha-06 has BILATERAL laterality on our disposable copy
        from backend.app.models import PatientModel
        db_init = TestSession()
        assign = db_init.query(ExerciseAssignmentModel).filter_by(assignment_id="assign-ayesha-06").first()
        assign.laterality = "BILATERAL"
        assign.prescribed_sets = 4
        assign.prescribed_reps = 15
        ayesha = db_init.query(PatientModel).filter_by(patient_id="patient-ayesha-01").first()
        therapist_id = ayesha.therapist_id
        db_init.commit()
        db_init.close()

        def override_get_db():
            db = TestSession()
            try:
                yield db
            finally:
                db.close()

        prev_override = app.dependency_overrides.get(get_db)
        app.dependency_overrides[get_db] = override_get_db
        try:
            client = TestClient(app)
            p_headers = {"Authorization": f"Bearer {_make_token('patient-ayesha-01', 'patient')}"}
            t_headers = {"Authorization": f"Bearer {_make_token(therapist_id, 'therapist')}"}

            metrics = [
                {
                    "rep_no": i,
                    "set_no": 1,
                    "form_score": 90.0,
                    "peak_angle_deg": 50.0,
                    "target_angle_deg": 50.0,
                    "violation_flags": [],
                    "temporal_classification": "correct",
                    "temporal_model_used": "BiGRU",
                    "timestamp_ms": 1000 + i * 1000,
                    "working_side": "left",
                }
                for i in range(1, 16)
            ] + [
                {
                    "rep_no": i,
                    "set_no": 1,
                    "form_score": 98.0,
                    "peak_angle_deg": 50.0,
                    "target_angle_deg": 50.0,
                    "violation_flags": [],
                    "temporal_classification": "correct",
                    "temporal_model_used": "BiGRU",
                    "timestamp_ms": 30000 + i * 1000,
                    "working_side": "right",
                }
                for i in range(1, 16)
            ]

            res = client.post(
                "/api/v1/sessions",
                headers=p_headers,
                json={
                    "assignment_id": "assign-ayesha-06",
                    "exercise_id": 6,
                    "started_at": "2026-12-05T16:30:00Z",
                    "completed_at": "2026-12-05T16:35:00Z",
                    "rep_count": 30,
                    "sets_completed": 1,
                    "mean_form_score": 94.0,
                    "post_session_pain": 1,
                    "working_side": "bilateral",
                    "repetition_metrics": metrics,
                    "detected_violations": [],
                },
            )
            self.assertEqual(res.status_code, 200, res.text)
            created = res.json()
            sid = created["session_id"]
            self.assertEqual(created["rep_count"], 30)
            self.assertEqual(created["sets_completed"], 1)
            self.assertEqual(created["mean_form_score"], 94.0)
            self.assertEqual(created["bilateral_summary"]["left_reps"], 15)
            self.assertEqual(created["bilateral_summary"]["right_reps"], 15)
            self.assertEqual(created["bilateral_summary"]["completed_sets"], 1)
            self.assertEqual(created["bilateral_summary"]["overall_bilateral_completion_pct"], 25)

            # Therapist dashboard session detail must match patient report identically
            t_res = client.get(f"/api/v1/therapist/sessions/{sid}", headers=t_headers)
            self.assertEqual(t_res.status_code, 200, t_res.text)
            t_data = t_res.json()
            self.assertEqual(t_data["rep_count"], 30)
            self.assertEqual(t_data["sets_completed"], 1)
            self.assertEqual(t_data["mean_form_score"], 94.0)
            self.assertEqual(len(t_data["repetition_metrics"]), 30)
            self.assertEqual(t_data["bilateral_summary"], created["bilateral_summary"])
        finally:
            if prev_override is not None:
                app.dependency_overrides[get_db] = prev_override
            else:
                app.dependency_overrides.pop(get_db, None)
            test_engine.dispose()
            shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()

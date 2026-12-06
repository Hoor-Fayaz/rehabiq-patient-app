import unittest

from fastapi import HTTPException
from sqlalchemy import create_engine, inspect, text

from backend.app.main import (
    _normalize_assignment_laterality,
    _validate_assignment_laterality,
    _validate_session_working_side,
)
from backend.app.migrations import upgrade_laterality_schema
from backend.app.schemas import CreateAssignmentInSchema, UpdateAssignmentInSchema


class TestExerciseLateralityMigration(unittest.TestCase):
    def test_migration_is_idempotent_and_preserves_legacy_rows(self):
        engine = create_engine("sqlite:///:memory:")
        with engine.begin() as conn:
            conn.execute(text("CREATE TABLE schema_migrations (revision_id VARCHAR(128) PRIMARY KEY, applied_at VARCHAR(64) NOT NULL)"))
            conn.execute(text("CREATE TABLE exercise_assignment (assignment_id TEXT PRIMARY KEY, patient_id TEXT NOT NULL, exercise_id INTEGER NOT NULL)"))
            conn.execute(text("CREATE TABLE session (session_id TEXT PRIMARY KEY)"))
            conn.execute(text("CREATE TABLE repetition_metric (metric_id TEXT PRIMARY KEY)"))
            conn.execute(text("INSERT INTO exercise_assignment VALUES ('legacy-a', 'patient-a', 9)"))

        first = upgrade_laterality_schema(engine)
        second = upgrade_laterality_schema(engine)
        self.assertEqual(len(first["actions"]), 5)
        self.assertEqual(second["actions"], [])
        inspector = inspect(engine)
        self.assertIn("laterality", {c["name"] for c in inspector.get_columns("exercise_assignment")})
        self.assertIn("prescribed_laterality", {c["name"] for c in inspector.get_columns("session")})
        self.assertIn("working_side", {c["name"] for c in inspector.get_columns("session")})
        with engine.connect() as conn:
            row = conn.execute(text("SELECT assignment_id, patient_id, exercise_id, laterality FROM exercise_assignment")).one()
        self.assertEqual(tuple(row), ("legacy-a", "patient-a", 9, None))
        engine.dispose()

    def test_assignment_and_session_cannot_override_prescribed_or_bilateral_side(self):
        _validate_assignment_laterality(9, "LEFT_ONLY")
        with self.assertRaises(HTTPException) as invalid_assignment:
            _validate_assignment_laterality(7, "RIGHT_ONLY")
        self.assertEqual(invalid_assignment.exception.status_code, 422)

        _validate_session_working_side(9, "LEFT_ONLY", "left", ["left"])
        with self.assertRaises(HTTPException) as wrong_side:
            _validate_session_working_side(9, "LEFT_ONLY", "right", ["right"])
        self.assertEqual(wrong_side.exception.status_code, 403)
        with self.assertRaises(HTTPException) as non_bilateral_squat:
            _validate_session_working_side(7, "BILATERAL", "left", ["left"])
        self.assertEqual(non_bilateral_squat.exception.status_code, 422)

    def test_laterality_normalization_and_no_silent_default_to_both(self):
        # Equivalent API inputs normalize cleanly
        self.assertEqual(CreateAssignmentInSchema(exercise_id=6, laterality="LEFT").laterality, "LEFT_ONLY")
        self.assertEqual(CreateAssignmentInSchema(exercise_id=6, laterality="RIGHT").laterality, "RIGHT_ONLY")
        self.assertEqual(CreateAssignmentInSchema(exercise_id=6, laterality="BOTH").laterality, "BILATERAL")
        self.assertEqual(CreateAssignmentInSchema(exercise_id=6, laterality="BOTH (Bilateral)").laterality, "BILATERAL")
        self.assertEqual(UpdateAssignmentInSchema(laterality="BOTH_SIDES").laterality, "BILATERAL")
        self.assertEqual(UpdateAssignmentInSchema(laterality="BOTH (Bilateral)").laterality, "BILATERAL")

        # Serializer normalization preserves explicit LEFT/RIGHT and never silently defaults missing single-limb to BOTH
        self.assertEqual(_normalize_assignment_laterality(6, "LEFT"), "LEFT_ONLY")
        self.assertEqual(_normalize_assignment_laterality(6, "RIGHT"), "RIGHT_ONLY")
        self.assertEqual(_normalize_assignment_laterality(6, "BOTH"), "BILATERAL")
        self.assertEqual(_normalize_assignment_laterality(6, "BOTH (Bilateral)"), "BILATERAL")
        self.assertIsNone(_normalize_assignment_laterality(6, None))
        self.assertIsNone(_normalize_assignment_laterality(6, "INVALID"))
        # Inherently bilateral exercises always normalize to BILATERAL
        self.assertEqual(_normalize_assignment_laterality(7, None), "BILATERAL")
        self.assertEqual(_normalize_assignment_laterality(1, None), "BILATERAL")
        self.assertEqual(_normalize_assignment_laterality(10, None), "BILATERAL")

    def test_therapist_to_patient_laterality_sync_e2e(self):
        """
        End-to-end verification across Therapist Assignment API -> DB -> Patient Assignment API:
        - Therapist updates #6 Leg Abduction to BOTH / LEFT / RIGHT
        - DB stores canonical laterality and GET /api/v1/patients/me/assignments returns it immediately
          with Cache-Control: no-store so patient app never receives stale cached assignments.
        - Missing (null) laterality remains null and never fakes BOTH.
        """
        import os
        import shutil
        import tempfile
        from datetime import datetime, timedelta, timezone
        import jwt
        from fastapi.testclient import TestClient
        from sqlalchemy.orm import sessionmaker
        from backend.app.main import app, get_db, JWT_SECRET, JWT_ALGORITHM
        from backend.app.migrations import upgrade_target_angle_schema
        from backend.app.models import ExerciseAssignmentModel

        def _token(sub: str, role: str) -> str:
            now = datetime.now(timezone.utc)
            return jwt.encode(
                {
                    "sub": sub,
                    "role": role,
                    "iat": int(now.timestamp()),
                    "exp": int((now + timedelta(hours=1)).timestamp()),
                },
                JWT_SECRET,
                algorithm=JWT_ALGORITHM,
            )

        src_db = os.path.abspath(
            os.path.join(os.path.dirname(__file__), "..", "rehabiq_local.db")
        )
        tmp_dir = tempfile.mkdtemp(prefix="rehabiq_lat_sync_")
        tmp_db = os.path.join(tmp_dir, "disposable.db")
        shutil.copy2(src_db, tmp_db)

        engine = create_engine(
            f"sqlite:///{tmp_db}", connect_args={"check_same_thread": False}
        )
        upgrade_laterality_schema(engine)
        upgrade_target_angle_schema(engine)
        SessionTesting = sessionmaker(autocommit=False, autoflush=False, bind=engine)

        def _override_get_db():
            db = SessionTesting()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = _override_get_db
        try:
            client = TestClient(app)
            therapist_headers = {"Authorization": f"Bearer {_token('therapist-sana-01', 'therapist')}"}
            patient_headers = {"Authorization": f"Bearer {_token('patient-ayesha-01', 'patient')}"}

            # 1. Initially legacy null in copied DB -> patient API returns null (no silent default to BOTH)
            res_init = client.get("/api/v1/patients/me/assignments", headers=patient_headers)
            self.assertEqual(res_init.status_code, 200)
            self.assertIn("no-store", res_init.headers.get("cache-control", ""))
            ex6_init = next(a for a in res_init.json() if a["exercise_id"] == 6)
            self.assertIsNone(ex6_init["laterality"])
            assignment_id = ex6_init["assignment_id"]

            # 2. Therapist selects BOTH -> DB stores BILATERAL and patient API immediately returns BILATERAL
            for therapist_input, expected in [
                ("BOTH", "BILATERAL"),
                ("BOTH (Bilateral)", "BILATERAL"),
                ("LEFT", "LEFT_ONLY"),
                ("RIGHT", "RIGHT_ONLY"),
                ("BILATERAL", "BILATERAL"),
            ]:
                put_res = client.put(
                    f"/api/v1/therapist/assignments/{assignment_id}",
                    headers=therapist_headers,
                    json={
                        "laterality": therapist_input,
                        "prescribed_sets": 3,
                        "prescribed_reps": 12,
                        "target_range": 50.0,
                    },
                )
                self.assertEqual(put_res.status_code, 200, put_res.text)
                self.assertEqual(put_res.json()["laterality"], expected)

                with SessionTesting() as db_check:
                    row = (
                        db_check.query(ExerciseAssignmentModel)
                        .filter_by(assignment_id=assignment_id)
                        .one()
                    )
                    self.assertEqual(row.laterality, expected)

                pat_res = client.get("/api/v1/patients/me/assignments", headers=patient_headers)
                self.assertEqual(pat_res.status_code, 200)
                ex6_after = next(a for a in pat_res.json() if a["exercise_id"] == 6)
                self.assertEqual(ex6_after["laterality"], expected)
                self.assertEqual(ex6_after["target_range"], 50.0)
                self.assertEqual(ex6_after["prescribed_sets"], 3)
                self.assertEqual(ex6_after["prescribed_reps"], 12)
        finally:
            app.dependency_overrides.pop(get_db, None)
            engine.dispose()
            shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()

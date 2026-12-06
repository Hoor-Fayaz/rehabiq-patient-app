"""
Comprehensive backend test suite for Patient-Specific Target Angle Configuration.

Covers:
1. Assigning an exercise with a custom target angle.
2. Saving the default angle (explicit or omitted).
3. Editing an existing assignment's target angle (PATCH & PUT).
4. Backend persistence across fresh DB sessions (simulated restart).
5. Therapist authorization (unauthenticated, patient token, cross-therapist 403).
6. Invalid, missing, non-numeric, and out-of-range angle rejection per exercise.
7. Strictly enforcing the 8 supported exercises (rejecting removed IDs 4, 8, 11, 12).
8. Patient API returning the latest configured target angle + metadata.
9. Legacy assignments without custom target angle falling back to exercise defaults,
   and idempotent backward-compatible schema migration.
"""

import os
import tempfile
import unittest

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker

from backend.app.exercise_config import (
    EXERCISE_TARGET_ANGLE_CONFIG,
    REMOVED_EXERCISE_IDS,
    SUPPORTED_EXERCISE_IDS,
)
from backend.app.main import app, get_db
from backend.app.migrations import (
    TARGET_ANGLE_REVISION_ID,
    upgrade_laterality_schema,
    upgrade_mobiphysio_schema,
    upgrade_target_angle_schema,
)
from backend.app.models import (
    Base,
    ExerciseAssignmentModel,
    ExerciseModel,
    PatientModel,
    TherapistModel,
)
from backend.app.security import hash_password


class TestTargetAngleConfiguration(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.tmpdir.name, "test_target_angles.db")
        self.engine = create_engine(
            f"sqlite:///{self.db_path}", connect_args={"check_same_thread": False}
        )
        self.SessionLocal = sessionmaker(
            autocommit=False, autoflush=False, bind=self.engine
        )
        Base.metadata.create_all(bind=self.engine)
        upgrade_mobiphysio_schema(self.engine)
        upgrade_laterality_schema(self.engine)
        upgrade_target_angle_schema(self.engine)

        # Seed exercises, two therapists, and two patients
        with self.SessionLocal() as db:
            for ex_id, cfg in EXERCISE_TARGET_ANGLE_CONFIG.items():
                db.add(
                    ExerciseModel(
                        exercise_id=ex_id,
                        name=cfg["name"],
                        target_area="Test Domain",
                        capture_view="Frontal",
                        default_target_range=cfg["default_target_angle"],
                    )
                )
            # Also seed removed exercise rows to verify API refuses them even if present in legacy DB
            for rem_id, rem_name in [
                (4, "Arm Raising"),
                (8, "Seated Knee Flexion/Extension"),
                (11, "Trunk Lateral Bending"),
                (12, "Trunk Rotation"),
            ]:
                db.add(
                    ExerciseModel(
                        exercise_id=rem_id,
                        name=rem_name,
                        target_area="Removed",
                        capture_view="Frontal",
                        default_target_range=90.0,
                    )
                )

            db.add(
                TherapistModel(
                    therapist_id="therapist-1",
                    full_name="Dr. Sana Khan",
                    organization="RehabIQ Clinic",
                    login_email="sana@test.pk",
                    password_hash=hash_password("Therapist2026!"),
                )
            )
            db.add(
                TherapistModel(
                    therapist_id="therapist-2",
                    full_name="Dr. Tariq Mehmood",
                    organization="Other Clinic",
                    login_email="tariq@test.pk",
                    password_hash=hash_password("Therapist2026!"),
                )
            )
            db.add(
                PatientModel(
                    patient_id="patient-1",
                    therapist_id="therapist-1",
                    full_name="Ayesha Malik",
                    email="ayesha@test.pk",
                    password_hash=hash_password("Patient2026!"),
                    preferred_language="en",
                )
            )
            db.add(
                PatientModel(
                    patient_id="patient-2",
                    therapist_id="therapist-2",
                    full_name="Bilal Ahmed",
                    email="bilal@test.pk",
                    password_hash=hash_password("Patient2026!"),
                    preferred_language="en",
                )
            )
            db.commit()

        def override_get_db():
            db = self.SessionLocal()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)

        self.t1_headers = self._login("sana@test.pk", "Therapist2026!")
        self.t2_headers = self._login("tariq@test.pk", "Therapist2026!")
        self.p1_headers = self._login("ayesha@test.pk", "Patient2026!")

    def tearDown(self):
        app.dependency_overrides.clear()
        self.engine.dispose()
        self.tmpdir.cleanup()

    def _login(self, email: str, password: str):
        resp = self.client.post(
            "/api/v1/auth/login", json={"email": email, "password": password}
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        return {"Authorization": f"Bearer {resp.json()['access_token']}"}

    def test_assign_custom_and_default_target_angles_and_persist(self):
        # 1. Assign Hip Flexion (#5, default 85°) with custom target 45°
        res_custom = self.client.post(
            "/api/v1/therapist/patients/patient-1/assignments",
            headers=self.t1_headers,
            json={
                "exercise_id": 5,
                "target_range": 45.0,
                "prescribed_sets": 3,
                "prescribed_reps": 10,
                "laterality": "LEFT_ONLY",
            },
        )
        self.assertEqual(res_custom.status_code, 201, res_custom.text)
        data = res_custom.json()
        self.assertEqual(data["target_range"], 45.0)
        self.assertEqual(data["default_target_angle"], 85.0)
        self.assertEqual(data["min_target_angle"], 25.0)
        self.assertEqual(data["max_target_angle"], 120.0)
        self.assertTrue(data["is_target_customized"])

        # 2. Assign Shoulder Abduction (#1, default 90°) omitting target_range -> uses default
        res_default = self.client.post(
            "/api/v1/therapist/patients/patient-1/assignments",
            headers=self.t1_headers,
            json={
                "exercise_id": 1,
                "prescribed_sets": 3,
                "prescribed_reps": 12,
                "laterality": "BILATERAL",
            },
        )
        self.assertEqual(res_default.status_code, 201, res_default.text)
        default_data = res_default.json()
        self.assertEqual(default_data["target_range"], 90.0)
        self.assertEqual(default_data["default_target_angle"], 90.0)
        self.assertFalse(default_data["is_target_customized"])

        # 3. Simulate app/backend restart by reading from a brand-new SQLAlchemy engine
        fresh_engine = create_engine(
            f"sqlite:///{self.db_path}", connect_args={"check_same_thread": False}
        )
        FreshSession = sessionmaker(bind=fresh_engine)
        with FreshSession() as fresh_db:
            persisted = (
                fresh_db.query(ExerciseAssignmentModel)
                .filter_by(assignment_id=data["assignment_id"])
                .first()
            )
            self.assertIsNotNone(persisted)
            self.assertEqual(persisted.target_range, 45.0)
            self.assertEqual(persisted.custom_target_angle, 45.0)
        fresh_engine.dispose()

        # 4. Patient API returns latest configured angle
        pat_res = self.client.get(
            "/api/v1/patients/me/assignments", headers=self.p1_headers
        )
        self.assertEqual(pat_res.status_code, 200)
        pat_assignments = {a["exercise_id"]: a for a in pat_res.json()}
        self.assertEqual(pat_assignments[5]["target_range"], 45.0)
        self.assertTrue(pat_assignments[5]["is_target_customized"])
        self.assertEqual(pat_assignments[1]["target_range"], 90.0)
        self.assertFalse(pat_assignments[1]["is_target_customized"])

    def test_edit_existing_assignment_target_angle_and_patient_sync(self):
        # Assign Leg Abduction (#6) at default 50°
        created = self.client.post(
            "/api/v1/therapist/patients/patient-1/assignments",
            headers=self.t1_headers,
            json={
                "exercise_id": 6,
                "target_range": 50.0,
                "prescribed_sets": 3,
                "prescribed_reps": 12,
                "laterality": "BILATERAL",
            },
        ).json()
        aid = created["assignment_id"]
        self.assertFalse(created["is_target_customized"])

        # Edit via PATCH /target-angle to 35°
        patch_res = self.client.patch(
            f"/api/v1/therapist/assignments/{aid}/target-angle",
            headers=self.t1_headers,
            json={"target_range": 35.0},
        )
        self.assertEqual(patch_res.status_code, 200, patch_res.text)
        patched = patch_res.json()
        self.assertEqual(patched["target_range"], 35.0)
        self.assertTrue(patched["is_target_customized"])
        self.assertIsNotNone(patched["target_angle_updated_at"])

        # Patient immediately receives 35°
        pat_list = self.client.get(
            "/api/v1/patients/me/assignments", headers=self.p1_headers
        ).json()
        self.assertEqual(pat_list[0]["target_range"], 35.0)

        # Edit via PUT back to default 50°
        put_res = self.client.put(
            f"/api/v1/therapist/assignments/{aid}",
            headers=self.t1_headers,
            json={"target_range": 50.0},
        )
        self.assertEqual(put_res.status_code, 200, put_res.text)
        self.assertEqual(put_res.json()["target_range"], 50.0)
        self.assertFalse(put_res.json()["is_target_customized"])

    def test_therapist_authorization_enforced(self):
        created = self.client.post(
            "/api/v1/therapist/patients/patient-1/assignments",
            headers=self.t1_headers,
            json={"exercise_id": 7, "target_range": 90.0, "laterality": "BILATERAL"},
        ).json()
        aid = created["assignment_id"]

        # Unauthenticated rejected
        unauth = self.client.patch(
            f"/api/v1/therapist/assignments/{aid}/target-angle",
            json={"target_range": 60.0},
        )
        self.assertIn(unauth.status_code, (401, 403))

        # Patient token rejected
        pat_attempt = self.client.patch(
            f"/api/v1/therapist/assignments/{aid}/target-angle",
            headers=self.p1_headers,
            json={"target_range": 60.0},
        )
        self.assertEqual(pat_attempt.status_code, 403)

        # Another clinician (therapist-2) rejected
        other_therapist = self.client.patch(
            f"/api/v1/therapist/assignments/{aid}/target-angle",
            headers=self.t2_headers,
            json={"target_range": 60.0},
        )
        self.assertEqual(other_therapist.status_code, 403)

    def test_invalid_out_of_range_and_removed_exercises_rejected(self):
        # Removed exercises (4, 8, 11, 12) rejected on creation
        for rem_id in REMOVED_EXERCISE_IDS:
            res = self.client.post(
                "/api/v1/therapist/patients/patient-1/assignments",
                headers=self.t1_headers,
                json={"exercise_id": rem_id, "target_range": 60.0},
            )
            self.assertEqual(res.status_code, 422, f"Removed exercise {rem_id} should be rejected")

        # Out-of-range on creation (Leg Abduction limits: 15°..65°)
        for bad_val in (10.0, 75.0, -5.0, 0.0, "not-a-number"):
            res = self.client.post(
                "/api/v1/therapist/patients/patient-1/assignments",
                headers=self.t1_headers,
                json={"exercise_id": 6, "target_range": bad_val, "laterality": "BILATERAL"},
            )
            self.assertEqual(res.status_code, 422, f"Expected 422 for {bad_val}, got {res.status_code}")

        # Create valid assignment then test invalid PATCH/PUT
        created = self.client.post(
            "/api/v1/therapist/patients/patient-1/assignments",
            headers=self.t1_headers,
            json={"exercise_id": 6, "target_range": 50.0, "laterality": "BILATERAL"},
        ).json()
        aid = created["assignment_id"]

        # Missing target_range on PATCH
        self.assertEqual(
            self.client.patch(
                f"/api/v1/therapist/assignments/{aid}/target-angle",
                headers=self.t1_headers,
                json={},
            ).status_code,
            422,
        )
        # Out-of-range on PATCH
        self.assertEqual(
            self.client.patch(
                f"/api/v1/therapist/assignments/{aid}/target-angle",
                headers=self.t1_headers,
                json={"target_range": 80.0},
            ).status_code,
            422,
        )
        # Explicit null on PUT
        self.assertEqual(
            self.client.put(
                f"/api/v1/therapist/assignments/{aid}",
                headers=self.t1_headers,
                json={"target_range": None},
            ).status_code,
            422,
        )

    def test_legacy_assignments_use_defaults_and_migration_is_idempotent(self):
        # Create a legacy DB without custom_target_angle / target_angle_updated_at
        legacy_db_path = os.path.join(self.tmpdir.name, "legacy.db")
        legacy_engine = create_engine(f"sqlite:///{legacy_db_path}")
        with legacy_engine.begin() as conn:
            conn.execute(
                text(
                    "CREATE TABLE exercise_assignment ("
                    "assignment_id VARCHAR PRIMARY KEY, "
                    "patient_id VARCHAR NOT NULL, "
                    "exercise_id INTEGER NOT NULL, "
                    "target_range FLOAT NOT NULL, "
                    "prescribed_sets INTEGER NOT NULL, "
                    "prescribed_reps INTEGER NOT NULL, "
                    "status VARCHAR NOT NULL)"
                )
            )
            conn.execute(
                text(
                    "INSERT INTO exercise_assignment VALUES "
                    "('legacy-1', 'patient-1', 5, 0.0, 3, 10, 'unlocked')"
                )
            )

        first = upgrade_target_angle_schema(legacy_engine)
        second = upgrade_target_angle_schema(legacy_engine)
        self.assertEqual(first["revision_id"], TARGET_ANGLE_REVISION_ID)
        self.assertIn("added_column:exercise_assignment.custom_target_angle", first["actions"])
        self.assertEqual(second["actions"], [])

        cols = {c["name"] for c in inspect(legacy_engine).get_columns("exercise_assignment")}
        self.assertIn("custom_target_angle", cols)
        self.assertIn("target_angle_updated_at", cols)
        legacy_engine.dispose()

        # Verify legacy row with target_range=0 and custom_target_angle=None returns default 85° via API
        with self.SessionLocal() as db:
            db.add(
                ExerciseAssignmentModel(
                    assignment_id="legacy-hip-05",
                    patient_id="patient-1",
                    exercise_id=5,
                    target_range=0.0,
                    custom_target_angle=None,
                    prescribed_sets=3,
                    prescribed_reps=10,
                    status="unlocked",
                )
            )
            # Also insert a removed-exercise row (#4) to verify it is filtered out
            db.add(
                ExerciseAssignmentModel(
                    assignment_id="legacy-removed-04",
                    patient_id="patient-1",
                    exercise_id=4,
                    target_range=120.0,
                    prescribed_sets=3,
                    prescribed_reps=10,
                    status="unlocked",
                )
            )
            db.commit()

        pat_res = self.client.get(
            "/api/v1/patients/me/assignments", headers=self.p1_headers
        )
        self.assertEqual(pat_res.status_code, 200)
        items = pat_res.json()
        self.assertEqual([i["exercise_id"] for i in items], [5])
        self.assertEqual(items[0]["target_range"], 85.0)
        self.assertFalse(items[0]["is_target_customized"])


if __name__ == "__main__":
    unittest.main()

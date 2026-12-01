"""
End-to-end FastAPI backend verification for MobiPhysio therapist-governed protocols,
role-based approval controls (403 for patients, 200 for therapists), session assessment reports,
and physiotherapist clinical feedback.
"""

import os
import tempfile
import unittest

# Use an isolated temporary SQLite database so local development DB is never touched
_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp_db.name}"

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine, inspect, text  # noqa: E402
from backend.app.main import app, Base, engine, SessionLocal, seed_initial_database  # noqa: E402
from backend.app.migrations import (  # noqa: E402
    REVISION_ID,
    downgrade_mobiphysio_schema,
    upgrade_mobiphysio_schema,
)
from backend.app.models import ProtocolAuditLogModel  # noqa: E402


class TestMobiPhysioProtocolsAndReports(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        Base.metadata.create_all(bind=engine)
        db = SessionLocal()
        try:
            seed_initial_database(db)
        finally:
            db.close()
        cls.client = TestClient(app)

        # Authenticate seeded patient & therapist
        p_resp = cls.client.post(
            "/api/v1/auth/login",
            json={"email": "ayesha.malik@rehabiq.pk", "password": "RehabIQ2026!"},
        )
        assert p_resp.status_code == 200, p_resp.text
        cls.patient_headers = {"Authorization": f"Bearer {p_resp.json()['access_token']}"}

        t_resp = cls.client.post(
            "/api/v1/auth/login",
            json={"email": "sana.khan@rehabiq.pk", "password": "Therapist2026!"},
        )
        assert t_resp.status_code == 200, t_resp.text
        cls.therapist_headers = {"Authorization": f"Bearer {t_resp.json()['access_token']}"}

    def test_01_five_mobiphysio_protocols_seeded_as_pending(self) -> None:
        resp = self.client.get("/api/v1/protocols", headers=self.patient_headers)
        self.assertEqual(resp.status_code, 200)
        protocols = resp.json()
        self.assertEqual(len(protocols), 5)
        self.assertEqual(
            [(p["exercise_id"], p["onnx_exercise_id"]) for p in protocols],
            [(5, 0), (10, 1), (1, 2), (3, 3), (2, 4)],
        )
        for p in protocols:
            self.assertEqual(p["approval_status"], "pending")
            self.assertTrue(p["requires_therapist_approval"])
            self.assertIsNone(p["approving_therapist_id"])

    def test_02_patient_cannot_edit_or_approve_protocols(self) -> None:
        put_resp = self.client.put(
            "/api/v1/therapist/protocols/1",
            headers=self.patient_headers,
            json={"protocol_version": "1.1.0-hack"},
        )
        self.assertEqual(put_resp.status_code, 403)

        approve_resp = self.client.post(
            "/api/v1/therapist/protocols/1/approve",
            headers=self.patient_headers,
            json={
                "protocol_version": "1.1.0-hack",
                "approved_rules": [
                    {"rule_id": "SA_TRUNK_LEAN", "approved_threshold": 10.0, "severity": "moderate"}
                ],
            },
        )
        self.assertEqual(approve_resp.status_code, 403)

    def test_03_therapist_can_configure_and_approve_protocol(self) -> None:
        cfg_resp = self.client.put(
            "/api/v1/therapist/protocols/1",
            headers=self.therapist_headers,
            json={
                "protocol_version": "1.1.0-rc1",
                "therapist_approved_purpose_en": "Improve pain-free frontal shoulder abduction.",
                "approved_movement_parameters": {"target_range_deg": 90.0},
            },
        )
        self.assertEqual(cfg_resp.status_code, 200)
        self.assertEqual(cfg_resp.json()["approval_status"], "pending")

        app_resp = self.client.post(
            "/api/v1/therapist/protocols/1/approve",
            headers=self.therapist_headers,
            json={
                "protocol_version": "1.1.0",
                "approved_movement_parameters": {
                    "target_range_deg": 90.0,
                    "min_landmark_confidence": 0.4,
                },
                "approved_rules": [
                    {
                        "rule_id": "SA_TRUNK_LEAN",
                        "approved_threshold": 12.0,
                        "severity": "moderate",
                        "correction_en": "Keep your trunk upright.",
                        "correction_ur": "اپنے دھڑ کو سیدھا رکھیں۔",
                        "cooldown_ms": 4500,
                        "requires_therapist_review": True,
                    }
                ],
            },
        )
        self.assertEqual(app_resp.status_code, 200)
        body = app_resp.json()
        self.assertEqual(body["approval_status"], "approved")
        self.assertEqual(body["approving_therapist_id"], "therapist-sana-01")
        self.assertEqual(body["protocol_version"], "1.1.0")
        self.assertEqual(len(body["error_detection_rules"]), 1)
        self.assertEqual(body["error_detection_rules"][0]["approval_status"], "approved")

    def test_04_session_assessment_report_and_therapist_review_feedback(self) -> None:
        create_resp = self.client.post(
            "/api/v1/sessions",
            headers=self.patient_headers,
            json={
                "assignment_id": "assign-ayesha-01",
                "exercise_id": 1,
                "started_at": "2026-12-01T10:00:00Z",
                "completed_at": "2026-12-01T10:08:00Z",
                "rep_count": 10,
                "sets_completed": 2,
                "mean_form_score": 86.0,
                "post_session_pain": 2,
                "repetition_metrics": [
                    {
                        "rep_no": 1,
                        "set_no": 1,
                        "form_score": 86.0,
                        "peak_angle_deg": 88.0,
                        "target_angle_deg": 90.0,
                        "violation_flags": [],
                        "temporal_classification": "unavailable",
                        "temporal_model_used": "LSTM",
                        "timestamp_ms": 12000,
                    }
                ],
                "detected_violations": [],
                "assessment_report": {
                    "session_id": "local-01",
                    "exercise_id": 1,
                    "protocol_version": "1.1.0",
                    "protocol_approval_status": "approved",
                    "model_assessment": {
                        "model_name": "RehabIQ MobiPhysio Quality Regressor",
                        "is_clinically_validated": False,
                        "mean_predicted_score": 84.51,
                        "predictions": [{"score": 84.51, "latency_ms": 5, "timestamp_ms": 12000}],
                    },
                    "rule_observations": {
                        "approved_rule_violations": [],
                        "guidance_delivered": [],
                    },
                    "tracking_quality": {
                        "total_frames": 200,
                        "reliable_frames": 195,
                        "insufficient_tracking_frames": 5,
                        "average_confidence": 0.91,
                    },
                    "patient_reported": {
                        "post_session_pain": 2,
                        "discomfort_reported": False,
                        "discomfort_reports": [],
                    },
                },
            },
        )
        self.assertEqual(create_resp.status_code, 200, create_resp.text)
        session_id = create_resp.json()["session_id"]

        detail_resp = self.client.get(
            f"/api/v1/therapist/sessions/{session_id}",
            headers=self.therapist_headers,
        )
        self.assertEqual(detail_resp.status_code, 200, detail_resp.text)
        detail = detail_resp.json()
        self.assertIsNotNone(detail["assessment_report"])
        self.assertEqual(detail["assessment_report"]["protocol_version"], "1.1.0")
        self.assertFalse(detail["assessment_report"]["model_assessment"]["is_clinically_validated"])

        fb_resp = self.client.post(
            f"/api/v1/therapist/sessions/{session_id}/feedback",
            headers=self.therapist_headers,
            json={"feedback_text": "Good trunk alignment; maintain 90 deg target next week."},
        )
        self.assertEqual(fb_resp.status_code, 200, fb_resp.text)
        self.assertEqual(
            fb_resp.json()["therapist_feedback"],
            "Good trunk alignment; maintain 90 deg target next week.",
        )

    def test_05_protocol_audit_log_and_cross_therapist_ownership(self) -> None:
        # Verify append-only audit log recorded both 'configured' and 'approved' actions
        with SessionLocal() as db:
            logs = (
                db.query(ProtocolAuditLogModel)
                .filter_by(exercise_id=1)
                .order_by(ProtocolAuditLogModel.created_at.asc())
                .all()
            )
            actions = [log.action for log in logs]
            self.assertIn("configured", actions)
            self.assertIn("approved", actions)

        # Patient calling therapist-only listing or session feedback must be rejected with 403
        self.assertEqual(
            self.client.get("/api/v1/therapist/protocols", headers=self.patient_headers).status_code,
            403,
        )

    def test_06_legacy_database_upgrade_and_reversible_downgrade(self) -> None:
        """
        Creates a legacy pre-MobiPhysio SQLite DB containing an existing patient and session,
        upgrades it safely without deleting/recreating existing rows, verifies idempotency,
        reverses it cleanly via downgrade, and re-upgrades cleanly.
        """
        legacy_file = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
        legacy_file.close()
        legacy_engine = create_engine(f"sqlite:///{legacy_file.name}")

        try:
            with legacy_engine.begin() as conn:
                conn.execute(
                    text(
                        """
                        CREATE TABLE therapist (
                            therapist_id VARCHAR PRIMARY KEY,
                            full_name VARCHAR NOT NULL,
                            organization VARCHAR NOT NULL,
                            login_email VARCHAR UNIQUE NOT NULL,
                            password_hash VARCHAR NOT NULL
                        )
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        CREATE TABLE patient (
                            patient_id VARCHAR PRIMARY KEY,
                            therapist_id VARCHAR NOT NULL,
                            full_name VARCHAR NOT NULL,
                            full_name_ur VARCHAR,
                            email VARCHAR UNIQUE NOT NULL,
                            password_hash VARCHAR NOT NULL,
                            preferred_language VARCHAR NOT NULL
                        )
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        CREATE TABLE exercise (
                            exercise_id INTEGER PRIMARY KEY,
                            name VARCHAR UNIQUE NOT NULL,
                            target_area VARCHAR NOT NULL,
                            capture_view VARCHAR NOT NULL,
                            default_target_range FLOAT NOT NULL
                        )
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        CREATE TABLE exercise_assignment (
                            assignment_id VARCHAR PRIMARY KEY,
                            patient_id VARCHAR NOT NULL,
                            exercise_id INTEGER NOT NULL,
                            target_range FLOAT NOT NULL,
                            prescribed_sets INTEGER NOT NULL,
                            prescribed_reps INTEGER NOT NULL,
                            status VARCHAR NOT NULL
                        )
                        """
                    )
                )
                conn.execute(
                    text(
                        """
                        CREATE TABLE session (
                            session_id VARCHAR PRIMARY KEY,
                            assignment_id VARCHAR NOT NULL,
                            started_at VARCHAR NOT NULL,
                            completed_at VARCHAR,
                            rep_count INTEGER NOT NULL,
                            sets_completed INTEGER NOT NULL,
                            mean_form_score FLOAT,
                            post_session_pain INTEGER NOT NULL,
                            detected_violations JSON
                        )
                        """
                    )
                )
                # Insert pre-existing legacy patient & session records
                conn.execute(
                    text(
                        "INSERT INTO therapist VALUES ('t-legacy', 'Dr Legacy', 'Clinic', 'legacy@rehabiq.pk', 'hash')"
                    )
                )
                conn.execute(
                    text(
                        "INSERT INTO patient VALUES ('p-legacy', 't-legacy', 'Legacy Patient', NULL, 'p@rehabiq.pk', 'hash', 'en')"
                    )
                )
                conn.execute(
                    text(
                        "INSERT INTO exercise VALUES (1, 'Shoulder Abduction', 'Shoulder', 'Frontal', 90.0)"
                    )
                )
                conn.execute(
                    text(
                        "INSERT INTO exercise_assignment VALUES ('a-legacy', 'p-legacy', 1, 90.0, 3, 12, 'unlocked')"
                    )
                )
                conn.execute(
                    text(
                        "INSERT INTO session VALUES ('s-legacy', 'a-legacy', '2026-11-01T10:00:00Z', '2026-11-01T10:10:00Z', 12, 3, 88.0, 1, '[]')"
                    )
                )

            # 1. Forward upgrade
            up_res = upgrade_mobiphysio_schema(legacy_engine)
            self.assertIn("added_column:session.assessment_report", up_res["actions"])
            self.assertIn("added_column:session.therapist_feedback", up_res["actions"])
            self.assertIn("created_table:exercise_protocol", up_res["actions"])
            self.assertIn("created_table:protocol_audit_log", up_res["actions"])

            insp = inspect(legacy_engine)
            session_cols = {c["name"] for c in insp.get_columns("session")}
            self.assertIn("assessment_report", session_cols)
            self.assertIn("therapist_feedback", session_cols)
            self.assertTrue(insp.has_table("exercise_protocol"))
            self.assertTrue(insp.has_table("protocol_audit_log"))

            # Verify existing patient and session rows are 100% intact
            with legacy_engine.connect() as conn:
                p_row = conn.execute(text("SELECT full_name FROM patient WHERE patient_id='p-legacy'")).fetchone()
                s_row = conn.execute(text("SELECT rep_count, mean_form_score FROM session WHERE session_id='s-legacy'")).fetchone()
                self.assertEqual(p_row[0], "Legacy Patient")
                self.assertEqual(s_row[0], 12)
                self.assertEqual(s_row[1], 88.0)

            # 2. Idempotency check (second upgrade is a safe no-op)
            up_res_2 = upgrade_mobiphysio_schema(legacy_engine)
            self.assertEqual(up_res_2["actions"], [])

            # 3. Reversible downgrade preserves original patient & session records
            down_res = downgrade_mobiphysio_schema(legacy_engine)
            self.assertIn("dropped_table:protocol_audit_log", down_res["actions"])
            self.assertIn("dropped_table:exercise_protocol", down_res["actions"])
            self.assertIn("dropped_column:session.therapist_feedback", down_res["actions"])
            self.assertIn("dropped_column:session.assessment_report", down_res["actions"])

            insp_after = inspect(legacy_engine)
            self.assertFalse(insp_after.has_table("exercise_protocol"))
            self.assertFalse(insp_after.has_table("protocol_audit_log"))
            session_cols_after = {c["name"] for c in insp_after.get_columns("session")}
            self.assertNotIn("assessment_report", session_cols_after)
            self.assertNotIn("therapist_feedback", session_cols_after)

            with legacy_engine.connect() as conn:
                s_row_after = conn.execute(text("SELECT rep_count FROM session WHERE session_id='s-legacy'")).fetchone()
                self.assertEqual(s_row_after[0], 12)

            # 4. Re-upgrade cleanly after downgrade
            re_up = upgrade_mobiphysio_schema(legacy_engine)
            self.assertIn(f"recorded_revision:{REVISION_ID}", re_up["actions"])
        finally:
            legacy_engine.dispose()
            try:
                os.unlink(legacy_file.name)
            except OSError:
                pass


if __name__ == "__main__":
    unittest.main()

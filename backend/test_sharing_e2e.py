"""
End-to-end backend tests for Patient-to-Physiotherapist Report & Video Sharing:
1. Unshared session report PDF & video are private (403 Forbidden to therapist).
2. Patient shares Report Only -> therapist can open PDF report & summary, video stays 403 Forbidden.
3. Patient uploads binary MP4 video -> shares Original Video with consent ->
   therapist dashboard displays video_consented=True, report_shared=True,
   therapist can open PDF report (200) AND stream exact uploaded video bytes (200 video/mp4).
4. Cross-therapist access is strictly rejected (403 Forbidden).
5. Post-session pain score syncs immediately on share.

Runs against an isolated disposable copy of SQLite + temp storage dir (never mutates rehabiq_local.db).
"""

import os
import shutil
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

import jwt
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.app.main import JWT_ALGORITHM, JWT_SECRET, app, get_db
from backend.app.migrations import (
    upgrade_laterality_schema,
    upgrade_target_angle_schema,
)
from backend.app.models import PatientModel, TherapistModel


def _make_token(sub: str, role: str) -> str:
    now_utc = datetime.now(timezone.utc)
    return jwt.encode(
        {"sub": sub, "role": role, "iat": now_utc, "exp": now_utc + timedelta(hours=1)},
        JWT_SECRET,
        algorithm=JWT_ALGORITHM,
    )


class TestSharingAndVideoEndToEnd(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = tempfile.mkdtemp(prefix="rehabiq_share_e2e_")
        self.tmp_db = os.path.join(self.tmp_dir, "test_share.db")
        self.tmp_storage = os.path.join(self.tmp_dir, "video_storage")
        os.makedirs(self.tmp_storage, exist_ok=True)
        self._prev_storage = os.environ.get("REHABIQ_STORAGE_DIR")
        os.environ["REHABIQ_STORAGE_DIR"] = self.tmp_storage

        src_db = os.path.abspath(
            os.path.join(os.path.dirname(__file__), "..", "rehabiq_local.db")
        )
        shutil.copy2(src_db, self.tmp_db)

        self.engine = create_engine(
            f"sqlite:///{self.tmp_db}", connect_args={"check_same_thread": False}
        )
        upgrade_laterality_schema(self.engine)
        upgrade_target_angle_schema(self.engine)
        self.TestSession = sessionmaker(
            autocommit=False, autoflush=False, bind=self.engine
        )

        db = self.TestSession()
        ayesha = db.query(PatientModel).filter_by(patient_id="patient-ayesha-01").first()
        self.assigned_therapist_id = ayesha.therapist_id
        other_therapist = (
            db.query(TherapistModel)
            .filter(TherapistModel.therapist_id != self.assigned_therapist_id)
            .first()
        )
        self.other_therapist_id = other_therapist.therapist_id if other_therapist else None
        db.close()

        def override_get_db():
            s = self.TestSession()
            try:
                yield s
            finally:
                s.close()

        self._prev_override = app.dependency_overrides.get(get_db)
        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)
        self.p_headers = {
            "Authorization": f"Bearer {_make_token('patient-ayesha-01', 'patient')}"
        }
        self.t_headers = {
            "Authorization": f"Bearer {_make_token(self.assigned_therapist_id, 'therapist')}"
        }

    def tearDown(self):
        if self._prev_override is not None:
            app.dependency_overrides[get_db] = self._prev_override
        else:
            app.dependency_overrides.pop(get_db, None)
        if self._prev_storage is not None:
            os.environ["REHABIQ_STORAGE_DIR"] = self._prev_storage
        else:
            os.environ.pop("REHABIQ_STORAGE_DIR", None)
        self.engine.dispose()
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    def _create_session(self) -> str:
        res = self.client.post(
            "/api/v1/sessions",
            headers=self.p_headers,
            json={
                "assignment_id": "assign-ayesha-06",
                "exercise_id": 6,
                "started_at": "2026-12-05T17:00:00Z",
                "completed_at": "2026-12-05T17:05:00Z",
                "rep_count": 2,
                "sets_completed": 1,
                "mean_form_score": 95.0,
                "post_session_pain": 2,
                "working_side": "left",
                "repetition_metrics": [
                    {
                        "rep_no": 1,
                        "set_no": 1,
                        "form_score": 94.0,
                        "peak_angle_deg": 49.0,
                        "target_angle_deg": 50.0,
                        "violation_flags": [],
                        "temporal_classification": "correct",
                        "temporal_model_used": "BiGRU",
                        "timestamp_ms": 1000,
                        "working_side": "left",
                    },
                    {
                        "rep_no": 2,
                        "set_no": 1,
                        "form_score": 96.0,
                        "peak_angle_deg": 50.0,
                        "target_angle_deg": 50.0,
                        "violation_flags": [],
                        "temporal_classification": "correct",
                        "temporal_model_used": "BiGRU",
                        "timestamp_ms": 3000,
                        "working_side": "left",
                    },
                ],
                "detected_violations": [],
            },
        )
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()["session_id"]

    def test_complete_privacy_report_and_video_sharing_lifecycle(self):
        sid = self._create_session()

        # 1. BEFORE SHARING: unshared report PDF & video must be 403 Forbidden
        detail_before = self.client.get(
            f"/api/v1/therapist/sessions/{sid}", headers=self.t_headers
        )
        self.assertEqual(detail_before.status_code, 200)
        self.assertFalse(detail_before.json()["report_shared"])
        self.assertFalse(detail_before.json()["video_consented"])
        self.assertIsNone(detail_before.json()["video_uri"])
        self.assertIsNone(detail_before.json()["report_pdf_uri"])
        self.assertIsNone(detail_before.json()["report_summary"])

        pdf_unshared = self.client.get(
            f"/api/v1/therapist/reports/{sid}/pdf", headers=self.t_headers
        )
        self.assertEqual(pdf_unshared.status_code, 403)

        vid_unshared = self.client.get(
            f"/api/v1/therapist/sessions/{sid}/video", headers=self.t_headers
        )
        self.assertEqual(vid_unshared.status_code, 403)

        # 2. REPORT-ONLY SHARING: report PDF accessible (200), video remains 403 Forbidden
        share_ro = self.client.post(
            f"/api/v1/sessions/{sid}/share",
            headers=self.p_headers,
            json={
                "mode": "report-only",
                "consent_given": True,
                "video_uri": None,
                "pose_evidence_uri": f"pose-skeleton-evidence://{sid}/17joint-sequence.json",
                "summary_metrics": {
                    "total_reps": 2,
                    "completed_sets": 1,
                    "mean_form_score": 95.0,
                    "post_session_pain": 4,
                    "detected_errors_count": 0,
                },
            },
        )
        self.assertEqual(share_ro.status_code, 200, share_ro.text)

        detail_ro = self.client.get(
            f"/api/v1/therapist/sessions/{sid}", headers=self.t_headers
        ).json()
        self.assertTrue(detail_ro["report_shared"])
        self.assertFalse(detail_ro["video_consented"])
        self.assertEqual(detail_ro["post_session_pain"], 4)
        self.assertIsNotNone(detail_ro["report_pdf_uri"])
        self.assertIsNotNone(detail_ro["report_summary"])

        pdf_shared = self.client.get(
            f"/api/v1/therapist/reports/{sid}/pdf", headers=self.t_headers
        )
        self.assertEqual(pdf_shared.status_code, 200)
        self.assertEqual(pdf_shared.headers["content-type"], "application/pdf")
        self.assertTrue(pdf_shared.content.startswith(b"%PDF"))

        vid_still_blocked = self.client.get(
            f"/api/v1/therapist/sessions/{sid}/video", headers=self.t_headers
        )
        self.assertEqual(vid_still_blocked.status_code, 403)

        # 3. VIDEO UPLOAD + VIDEO SHARING: patient uploads MP4 bytes -> shares -> therapist plays exact bytes
        fake_mp4 = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isomREHABIQ_TEST_VIDEO_BYTES"
        up_res = self.client.post(
            f"/api/v1/sessions/{sid}/video",
            headers={**self.p_headers, "Content-Type": "video/mp4"},
            content=fake_mp4,
        )
        self.assertEqual(up_res.status_code, 200, up_res.text)
        stored_uri = up_res.json()["video_uri"]
        self.assertTrue(os.path.isfile(stored_uri))

        share_vid = self.client.post(
            f"/api/v1/sessions/{sid}/share",
            headers=self.p_headers,
            json={
                "mode": "video",
                "consent_given": True,
                "video_uri": stored_uri,
                "pose_evidence_uri": f"pose-skeleton-evidence://{sid}/17joint-sequence.json",
                "summary_metrics": {
                    "total_reps": 2,
                    "completed_sets": 1,
                    "mean_form_score": 95.0,
                    "post_session_pain": 3,
                    "detected_errors_count": 0,
                },
            },
        )
        self.assertEqual(share_vid.status_code, 200, share_vid.text)

        detail_vid = self.client.get(
            f"/api/v1/therapist/sessions/{sid}", headers=self.t_headers
        ).json()
        self.assertTrue(detail_vid["report_shared"])
        self.assertTrue(detail_vid["video_consented"])
        self.assertEqual(detail_vid["video_uri"], f"/api/v1/therapist/sessions/{sid}/video")

        play_res = self.client.get(detail_vid["video_uri"], headers=self.t_headers)
        self.assertEqual(play_res.status_code, 200)
        self.assertEqual(play_res.headers["content-type"], "video/mp4")
        self.assertEqual(play_res.content, fake_mp4)

        # 4. CROSS-THERAPIST PRIVACY: another therapist cannot open report or video (403)
        if self.other_therapist_id:
            other_headers = {
                "Authorization": f"Bearer {_make_token(self.other_therapist_id, 'therapist')}"
            }
            self.assertEqual(
                self.client.get(f"/api/v1/therapist/sessions/{sid}/video", headers=other_headers).status_code,
                403,
            )
            self.assertEqual(
                self.client.get(f"/api/v1/therapist/reports/{sid}/pdf", headers=other_headers).status_code,
                403,
            )


if __name__ == "__main__":
    unittest.main()

"""
Stage 4 Verification Tests: Session Monitoring & Privacy-Preserved Playback
Tests all 12 criteria mandated by the Stage 4 specification:
1. Therapist can retrieve their own patient's sessions.
2. Therapist cannot retrieve another therapist's sessions (403).
3. Patient token cannot access therapist session endpoints (403).
4. Invalid session ID returns 404.
5. Video-consented session returns video access only with valid consent.
6. Report-only session returns video_uri null.
7. Missing consent returns video_uri null.
8. Explicitly denied consent returns video_uri null.
9. Video access endpoint is protected against direct bypass, unauthorized role, cross-clinician access, and report-only requests.
10. Session metrics and repetition records match database values.
11. Historical sessions remain unchanged.
12. Existing patient session submission still works.
"""

import os
import sys
import uuid
from fastapi.testclient import TestClient

from backend.app.main import app, get_db
from backend.app.models import (
    ExerciseAssignmentModel,
    ExerciseModel,
    PatientModel,
    RepetitionMetricModel,
    ReportModel,
    SessionModel,
    SharePreferenceModel,
    TherapistModel,
)

client = TestClient(app)


def get_token(email: str, password: str = "Therapist2026!") -> str:
    res = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, f"Login failed for {email}: {res.text}"
    return res.json()["access_token"]


def run_stage4_tests():
    print("\n--- Running Stage 4 Session Monitoring & Privacy Playback Tests ---")

    # 1. Login Dr. Sana Khan (owns Ayesha Malik)
    sana_token = get_token("sana.khan@rehabiq.pk")
    sana_headers = {"Authorization": f"Bearer {sana_token}"}

    # 2. Login Dr. Tariq Mehmood (owns Bob Jenkins)
    tariq_token = get_token("tariq.mehmood@rehabiq.pk", password="TherapistPass2026!")
    tariq_headers = {"Authorization": f"Bearer {tariq_token}"}

    # 3. Login Patient Ayesha
    ayesha_token = get_token("ayesha.malik@rehabiq.pk", password="RehabIQ2026!")
    ayesha_headers = {"Authorization": f"Bearer {ayesha_token}"}

    # Database session for ground-truth verification
    db = next(get_db())

    # Count historical sessions before running tests
    initial_session_count = db.query(SessionModel).count()

    # Find sample sessions in DB:
    # A. Consented video session
    video_share = (
        db.query(SharePreferenceModel)
        .filter_by(mode="video", consent_given=True)
        .first()
    )
    assert video_share is not None, "Fixture error: expected at least one video-consented session"
    video_session_id = video_share.session_id

    # B. Report-only session with completed repetitions
    report_share = (
        db.query(SharePreferenceModel)
        .join(SessionModel)
        .filter(
            SharePreferenceModel.mode == "report-only",
            SharePreferenceModel.consent_given == True,
            SessionModel.rep_count > 0,
        )
        .first()
    )
    assert report_share is not None, "Fixture error: expected at least one completed report-only session"
    report_session_id = report_share.session_id

    # C. Missing consent session (no SharePreference record)
    all_shared_ids = {s.session_id for s in db.query(SharePreferenceModel).all()}
    unshared_session = (
        db.query(SessionModel)
        .filter(~SessionModel.session_id.in_(all_shared_ids))
        .first()
    )
    assert unshared_session is not None, "Fixture error: expected at least one session without share preference"
    missing_consent_session_id = unshared_session.session_id

    # --------------------------------------------------------------------------
    # Test 1: Therapist can retrieve their own patient's sessions
    # --------------------------------------------------------------------------
    res = client.get("/api/v1/therapist/sessions", headers=sana_headers)
    assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
    sana_sessions = res.json()
    assert len(sana_sessions) > 0, "Dr. Sana should have sessions for Ayesha"
    assert all(s["patient_id"] == "patient-ayesha-01" for s in sana_sessions)

    # Test patient-specific route alias
    res_alias = client.get(
        "/api/v1/therapist/patients/patient-ayesha-01/sessions", headers=sana_headers
    )
    assert res_alias.status_code == 200
    assert len(res_alias.json()) == len(sana_sessions)
    print(f"✓ Test 1 Passed: Dr. Sana retrieved {len(sana_sessions)} sessions for Ayesha")

    # --------------------------------------------------------------------------
    # Test 2: Therapist cannot retrieve another therapist's sessions (403)
    # --------------------------------------------------------------------------
    # Dr. Tariq querying Ayesha's sessions via patient_id query param
    res = client.get(
        "/api/v1/therapist/sessions?patient_id=patient-ayesha-01", headers=tariq_headers
    )
    assert res.status_code == 403, f"Expected 403 Forbidden, got {res.status_code}"

    # Dr. Tariq querying via path param
    res = client.get(
        "/api/v1/therapist/patients/patient-ayesha-01/sessions", headers=tariq_headers
    )
    assert res.status_code == 403, f"Expected 403 Forbidden, got {res.status_code}"

    # Dr. Tariq requesting session detail of Dr. Sana's patient
    res = client.get(
        f"/api/v1/therapist/sessions/{video_session_id}", headers=tariq_headers
    )
    assert res.status_code == 403, f"Expected 403 Forbidden, got {res.status_code}"
    print("✓ Test 2 Passed: Cross-therapist session access strictly blocked (403)")

    # --------------------------------------------------------------------------
    # Test 3: Patient token cannot access therapist session endpoints (403)
    # --------------------------------------------------------------------------
    res = client.get("/api/v1/therapist/sessions", headers=ayesha_headers)
    assert res.status_code == 403
    res = client.get(
        f"/api/v1/therapist/sessions/{video_session_id}", headers=ayesha_headers
    )
    assert res.status_code == 403
    res = client.get(
        f"/api/v1/therapist/sessions/{video_session_id}/video", headers=ayesha_headers
    )
    assert res.status_code == 403
    print("✓ Test 3 Passed: Patient tokens rejected from therapist session endpoints (403)")

    # --------------------------------------------------------------------------
    # Test 4: Invalid session ID returns 404
    # --------------------------------------------------------------------------
    res = client.get(
        "/api/v1/therapist/sessions/sess-non-existent-xyz", headers=sana_headers
    )
    assert res.status_code == 404
    res = client.get(
        "/api/v1/therapist/sessions/sess-non-existent-xyz/video", headers=sana_headers
    )
    assert res.status_code == 404
    print("✓ Test 4 Passed: Non-existent session IDs return 404")

    # --------------------------------------------------------------------------
    # Test 5: Video-consented session: consent verified, missing file returns 404
    # and real video file streams successfully with 200 OK
    # --------------------------------------------------------------------------
    res = client.get(
        f"/api/v1/therapist/sessions/{video_session_id}", headers=sana_headers
    )
    assert res.status_code == 200
    detail = res.json()
    assert detail["sharing_mode"] == "video"
    assert detail["video_consented"] is True
    assert detail["video_uri"] == f"/api/v1/therapist/sessions/{video_session_id}/video"

    # Accessing video endpoint where underlying file is not on disk returns 404
    # (Proves system never fabricates fake video playback when physical files are absent)
    res_video_missing = client.get(
        f"/api/v1/therapist/sessions/{video_session_id}/video", headers=sana_headers
    )
    assert res_video_missing.status_code == 404
    assert "Video recording file is not present in storage" in res_video_missing.json()["detail"]

    # Now verify streaming pipeline when an authorized video file actually exists
    # Create an approved test session storage fixture
    storage_dir = os.path.abspath(
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "storage", "sessions")
    )
    os.makedirs(storage_dir, exist_ok=True)
    test_video_path = os.path.join(storage_dir, "test_authorized_stream.mp4")
    with open(test_video_path, "wb") as f:
        # Minimal mp4 header simulation bytes
        f.write(b"\x00\x00\x00\x20ftypisom\x00\x00\x02\x00isomiso2mp41\x00\x00\x00\x08free")

    stream_test_sess_id = f"sess-stream-{uuid.uuid4().hex[:6]}"
    stream_sess = SessionModel(
        session_id=stream_test_sess_id,
        assignment_id="assign-ayesha-06",
        started_at="2026-11-24T22:00:00Z",
        completed_at="2026-11-24T22:10:00Z",
        rep_count=10,
        sets_completed=1,
        mean_form_score=92.0,
        post_session_pain=1,
    )
    stream_share = SharePreferenceModel(
        share_id=f"share-stream-{uuid.uuid4().hex[:6]}",
        session_id=stream_test_sess_id,
        mode="video",
        consent_given=True,
        video_uri=f"file://{test_video_path}",
    )
    db.add(stream_sess)
    db.add(stream_share)
    db.commit()

    try:
        # Authenticated streaming through therapist video endpoint
        res_stream = client.get(
            f"/api/v1/therapist/sessions/{stream_test_sess_id}/video", headers=sana_headers
        )
        assert res_stream.status_code == 200, f"Streaming failed: {res_stream.text}"
        assert "video/mp4" in res_stream.headers.get("content-type", "")
        assert len(res_stream.content) > 0, "Video payload should stream binary content"
    finally:
        # Clean up temporary test video file and session
        if os.path.exists(test_video_path):
            os.remove(test_video_path)
        db.delete(stream_share)
        db.delete(stream_sess)
        db.commit()

    print(f"✓ Test 5 Passed: Consented session delivers authorized route; missing file returns 404; existing file streams 200 OK")

    # --------------------------------------------------------------------------
    # Test 6: Report-only session: video_uri is null, video_consented is FALSE
    # --------------------------------------------------------------------------
    res = client.get(
        f"/api/v1/therapist/sessions/{report_session_id}", headers=sana_headers
    )
    assert res.status_code == 200
    detail = res.json()
    assert detail["sharing_mode"] == "report-only"
    # Strict consent semantics: video_consented must be FALSE in report-only mode
    assert detail["video_consented"] is False
    assert detail["video_uri"] is None
    # Clinical report metrics, repetition metrics, and form scores must remain intact
    assert detail["mean_form_score"] is not None
    assert len(detail["repetition_metrics"]) > 0
    assert detail["range_of_motion_avg"] > 0
    print(f"✓ Test 6 Passed: Report-only session ({report_session_id}) has video_consented=False and video_uri=None")

    # --------------------------------------------------------------------------
    # Test 7: Missing consent returns video_uri null
    # --------------------------------------------------------------------------
    res = client.get(
        f"/api/v1/therapist/sessions/{missing_consent_session_id}", headers=sana_headers
    )
    assert res.status_code == 200
    detail = res.json()
    assert detail["video_consented"] is False
    assert detail["video_uri"] is None
    print(f"✓ Test 7 Passed: Missing consent session ({missing_consent_session_id}) yields video_uri None")

    # --------------------------------------------------------------------------
    # Test 8: Explicitly denied consent returns video_uri null
    # --------------------------------------------------------------------------
    # Create a test session with consent_given = False
    test_denied_session_id = f"sess-denied-{uuid.uuid4().hex[:6]}"
    test_session = SessionModel(
        session_id=test_denied_session_id,
        assignment_id="assign-ayesha-06",
        started_at="2026-11-20T10:00:00Z",
        completed_at="2026-11-20T10:10:00Z",
        rep_count=10,
        sets_completed=1,
        mean_form_score=85.0,
        post_session_pain=2,
    )
    test_share = SharePreferenceModel(
        share_id=f"share-denied-{uuid.uuid4().hex[:6]}",
        session_id=test_denied_session_id,
        mode="video",
        consent_given=False,  # Explicitly denied/withheld
        video_uri="file:///storage/rehabiq/unconsented.mp4",
    )
    db.add(test_session)
    db.add(test_share)
    db.commit()

    res = client.get(
        f"/api/v1/therapist/sessions/{test_denied_session_id}", headers=sana_headers
    )
    assert res.status_code == 200
    detail = res.json()
    assert detail["video_consented"] is False
    assert detail["video_uri"] is None

    # Attempting video endpoint on unconsented video must fail with 403
    res_video_denied = client.get(
        f"/api/v1/therapist/sessions/{test_denied_session_id}/video", headers=sana_headers
    )
    assert res_video_denied.status_code == 403, f"Expected 403, got {res_video_denied.status_code}"

    # Clean up temporary test records to preserve pristine database state
    db.delete(test_share)
    db.delete(test_session)
    db.commit()

    print("✓ Test 8 Passed: Explicitly denied consent results in video_uri None and video access 403")

    # --------------------------------------------------------------------------
    # Test 9: Video access endpoint is protected against direct bypass and attacks
    # --------------------------------------------------------------------------
    # Unauthenticated attempt (401)
    res = client.get(f"/api/v1/therapist/sessions/{video_session_id}/video")
    assert res.status_code == 401

    # Cross-therapist attempt: Dr. Tariq accessing Dr. Sana's patient session video (403)
    res_cross = client.get(
        f"/api/v1/therapist/sessions/{video_session_id}/video", headers=tariq_headers
    )
    assert res_cross.status_code == 403, f"Expected 403, got {res_cross.status_code}"
    assert "belongs to another clinician" in res_cross.json()["detail"]

    # Attempting video access on a report-only session (403)
    res = client.get(
        f"/api/v1/therapist/sessions/{report_session_id}/video", headers=sana_headers
    )
    assert res.status_code == 403, f"Expected 403, got {res.status_code}"
    assert "report-only mode" in res.json()["detail"]

    # Path traversal attack detection
    traversal_sess_id = f"sess-traversal-{uuid.uuid4().hex[:6]}"
    traversal_sess = SessionModel(
        session_id=traversal_sess_id,
        assignment_id="assign-ayesha-06",
        started_at="2026-11-24T22:30:00Z",
        completed_at="2026-11-24T22:40:00Z",
        rep_count=5,
        sets_completed=1,
        mean_form_score=80.0,
        post_session_pain=0,
    )
    traversal_share = SharePreferenceModel(
        share_id=f"share-trav-{uuid.uuid4().hex[:6]}",
        session_id=traversal_sess_id,
        mode="video",
        consent_given=True,
        video_uri="file:///storage/sessions/../../../../etc/passwd",
    )
    db.add(traversal_sess)
    db.add(traversal_share)
    db.commit()

    try:
        res_trav = client.get(
            f"/api/v1/therapist/sessions/{traversal_sess_id}/video", headers=sana_headers
        )
        assert res_trav.status_code == 403, f"Expected 403 on path traversal, got {res_trav.status_code}"
        assert "path traversal" in res_trav.json()["detail"].lower()
    finally:
        db.delete(traversal_share)
        db.delete(traversal_sess)
        db.commit()

    # Symlink escape attack detection
    storage_dir = os.path.abspath(
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "storage", "sessions")
    )
    os.makedirs(storage_dir, exist_ok=True)
    symlink_path = os.path.join(storage_dir, "symlink_escape_test.mp4")
    target_path = "/etc/hosts"
    if os.path.exists(symlink_path):
        os.remove(symlink_path)
    os.symlink(target_path, symlink_path)

    symlink_sess_id = f"sess-symlink-{uuid.uuid4().hex[:6]}"
    symlink_sess = SessionModel(
        session_id=symlink_sess_id,
        assignment_id="assign-ayesha-06",
        started_at="2026-11-24T22:45:00Z",
        completed_at="2026-11-24T22:50:00Z",
        rep_count=3,
        sets_completed=1,
        mean_form_score=85.0,
        post_session_pain=0,
    )
    symlink_share = SharePreferenceModel(
        share_id=f"share-sym-{uuid.uuid4().hex[:6]}",
        session_id=symlink_sess_id,
        mode="video",
        consent_given=True,
        video_uri=f"file://{symlink_path}",
    )
    db.add(symlink_sess)
    db.add(symlink_share)
    db.commit()

    try:
        res_sym = client.get(
            f"/api/v1/therapist/sessions/{symlink_sess_id}/video", headers=sana_headers
        )
        assert res_sym.status_code == 403, f"Expected 403 on symlink, got {res_sym.status_code}"
        assert "symbolic links" in res_sym.json()["detail"].lower()
    finally:
        if os.path.islink(symlink_path) or os.path.exists(symlink_path):
            os.remove(symlink_path)
        db.delete(symlink_share)
        db.delete(symlink_sess)
        db.commit()

    print("✓ Test 9 Passed: Direct video access requires authentication, blocks cross-therapist (403), blocks report-only (403), rejects path traversal (403), and rejects symlinks (403)")

    # --------------------------------------------------------------------------
    # Test 10: Session metrics and repetition records match database values
    # --------------------------------------------------------------------------
    res = client.get(
        f"/api/v1/therapist/sessions/{video_session_id}", headers=sana_headers
    )
    data = res.json()
    db_session = db.query(SessionModel).filter_by(session_id=video_session_id).first()
    assert data["rep_count"] == db_session.rep_count
    assert data["mean_form_score"] == db_session.mean_form_score
    assert data["post_session_pain"] == db_session.post_session_pain

    db_reps = (
        db.query(RepetitionMetricModel)
        .filter_by(session_id=video_session_id)
        .order_by(RepetitionMetricModel.set_no.asc(), RepetitionMetricModel.rep_no.asc())
        .all()
    )
    assert len(data["repetition_metrics"]) == len(db_reps)
    for api_rep, db_rep in zip(data["repetition_metrics"], db_reps):
        assert api_rep["rep_no"] == db_rep.rep_no
        assert api_rep["peak_angle_deg"] == db_rep.peak_angle_deg
        assert api_rep["target_angle_deg"] == db_rep.target_angle_deg
        assert api_rep["timestamp_ms"] == db_rep.timestamp_ms
    print("✓ Test 10 Passed: API response fields match database rows exactly")

    # --------------------------------------------------------------------------
    # Test 11: Historical sessions remain unchanged
    # --------------------------------------------------------------------------
    current_session_count = db.query(SessionModel).count()
    assert current_session_count == initial_session_count
    # Verify the original 37 session records were not modified
    orig_sess = db.query(SessionModel).filter_by(session_id="sess-0a4c903d47").first()
    assert orig_sess.rep_count == 2
    assert orig_sess.mean_form_score == 88.5
    print("✓ Test 11 Passed: Historical session records and counts remain intact")

    # --------------------------------------------------------------------------
    # Test 12: Existing patient session submission still works
    # --------------------------------------------------------------------------
    new_sess_payload = {
        "assignment_id": "assign-ayesha-06",
        "exercise_id": 6,
        "started_at": "2026-11-24T18:00:00Z",
        "completed_at": "2026-11-24T18:08:00Z",
        "rep_count": 8,
        "sets_completed": 1,
        "mean_form_score": 93.0,
        "post_session_pain": 1,
        "repetition_metrics": [
            {
                "rep_no": 1,
                "set_no": 1,
                "form_score": 93.0,
                "peak_angle_deg": 46.0,
                "target_angle_deg": 45.0,
                "violation_flags": [],
                "temporal_classification": "correct",
                "temporal_model_used": "LSTM",
                "timestamp_ms": 1200,
            }
        ],
        "detected_violations": [],
    }
    res = client.post("/api/v1/sessions", json=new_sess_payload, headers=ayesha_headers)
    assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
    new_sess = res.json()
    new_sess_id = new_sess["session_id"]
    assert new_sess["mean_form_score"] == 93.0

    # Verify Dr. Sana can immediately see this newly submitted session
    res_sana = client.get(
        f"/api/v1/therapist/sessions/{new_sess_id}", headers=sana_headers
    )
    assert res_sana.status_code == 200
    assert res_sana.json()["mean_form_score"] == 93.0

    # Clean up test session records
    db.query(RepetitionMetricModel).filter_by(session_id=new_sess_id).delete()
    db.query(SessionModel).filter_by(session_id=new_sess_id).delete()
    db.commit()

    print("✓ Test 12 Passed: Patient session submission and therapist synchronization work flawlessly")

    print("\nALL 12 STAGE 4 SESSION MONITORING & PRIVACY PLAYBACK TESTS PASSED SUCCESSFULLY!\n")


if __name__ == "__main__":
    run_stage4_tests()

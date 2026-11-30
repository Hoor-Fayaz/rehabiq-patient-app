"""
End-to-end verification suite for the RehabIQ FastAPI + SQLAlchemy + JWT/OAuth2 backend.
Tests authentication, therapist-controlled exercise locking, session storage,
report-only vs. video sharing privacy enforcement, and RAG retrieval.
"""

from fastapi.testclient import TestClient
from backend.app.main import app, Base, engine, SessionLocal, seed_initial_database
from backend.app.models import SessionModel, RepetitionMetricModel, SharePreferenceModel, ReportModel

Base.metadata.create_all(bind=engine)
with SessionLocal() as db:
    seed_initial_database(db)

client = TestClient(app)


def run_backend_audit_tests():
    # 1. Invalid login rejected
    bad_resp = client.post(
        "/api/v1/auth/login",
        json={"email": "ayesha.malik@rehabiq.pk", "password": "wrong"},
    )
    assert bad_resp.status_code == 401, f"Expected 401, got {bad_resp.status_code}"

    # 2. Valid patient login returns JWT Bearer token and profile
    login_resp = client.post(
        "/api/v1/auth/login",
        json={"email": "ayesha.malik@rehabiq.pk", "password": "RehabIQ2026!"},
    )
    assert login_resp.status_code == 200, login_resp.text
    login_data = login_resp.json()
    token = login_data["access_token"]
    assert login_data["role"] == "patient"
    assert login_data["patient"]["full_name"] == "Ayesha Malik"
    headers = {"Authorization": f"Bearer {token}"}

    # 3. Fetch therapist-controlled assignments for the 12 exercises
    assign_resp = client.get("/api/v1/patients/me/assignments", headers=headers)
    assert assign_resp.status_code == 200
    assignments = assign_resp.json()
    assert len(assignments) == 12
    unlocked = [a for a in assignments if a["status"] == "unlocked"]
    locked = [a for a in assignments if a["status"] == "locked"]
    assert len(unlocked) == 3
    assert len(locked) == 9

    # 4. Attempting to record a session for a LOCKED exercise (e.g. #7 Squat) is forbidden (403)
    locked_assign = next(a for a in assignments if a["exercise_id"] == 7)
    forbidden_sess = client.post(
        "/api/v1/sessions",
        headers=headers,
        json={
            "assignment_id": locked_assign["assignment_id"],
            "exercise_id": 7,
            "started_at": "2026-11-15T03:00:00Z",
            "completed_at": "2026-11-15T03:05:00Z",
            "rep_count": 10,
            "sets_completed": 3,
            "mean_form_score": 85.0,
            "post_session_pain": 2,
            "repetition_metrics": [],
            "detected_violations": [],
        },
    )
    assert forbidden_sess.status_code == 403

    # 5. Recording a session for an UNLOCKED exercise (#6 Leg Abduction) succeeds
    unlocked_assign = next(a for a in assignments if a["exercise_id"] == 6)
    create_sess = client.post(
        "/api/v1/sessions",
        headers=headers,
        json={
            "assignment_id": unlocked_assign["assignment_id"],
            "exercise_id": 6,
            "started_at": "2026-11-15T03:10:00Z",
            "completed_at": "2026-11-15T03:18:00Z",
            "rep_count": 2,
            "sets_completed": 1,
            "mean_form_score": 88.5,
            "post_session_pain": 2,
            "repetition_metrics": [
                {
                    "rep_no": 1,
                    "set_no": 1,
                    "form_score": 92.0,
                    "peak_angle_deg": 45.0,
                    "target_angle_deg": 45.0,
                    "violation_flags": [],
                    "temporal_classification": "unavailable",
                    "temporal_model_used": "LSTM",
                    "timestamp_ms": 1000,
                },
                {
                    "rep_no": 2,
                    "set_no": 1,
                    "form_score": 85.0,
                    "peak_angle_deg": 42.0,
                    "target_angle_deg": 45.0,
                    "violation_flags": ["Knee bent inward"],
                    "temporal_classification": "unavailable",
                    "temporal_model_used": "LSTM",
                    "timestamp_ms": 5000,
                },
            ],
            "detected_violations": [
                {
                    "code": "KNEE_BENT_INWARD",
                    "title_en": "Knee bent inward",
                    "severity": "Needs focus",
                    "set_no": 1,
                    "rep_no": 2,
                }
            ],
        },
    )
    assert create_sess.status_code == 200, create_sess.text
    created_session = create_sess.json()
    session_id = created_session["session_id"]
    assert created_session["rep_count"] == 2

    # 6. Verify Option 2 (Report-Only sharing) strictly forces video_uri to None even if a URI was supplied
    share_report_resp = client.post(
        f"/api/v1/sessions/{session_id}/share",
        headers=headers,
        json={
            "mode": "report-only",
            "consent_given": True,
            "video_uri": "file:///should_be_stripped.mp4",
            "pose_evidence_uri": f"pose-skeleton-evidence://{session_id}/17joint.json",
            "summary_metrics": {"total_reps": 2, "mean_form_score": 88.5},
        },
    )
    assert share_report_resp.status_code == 200, share_report_resp.text
    share_report_data = share_report_resp.json()
    assert share_report_data["share_preference"]["mode"] == "report-only"
    assert share_report_data["share_preference"]["video_uri"] is None

    # 7. Verify Option 1 (Video sharing) stores video_uri when explicit consent is given
    share_video_resp = client.post(
        f"/api/v1/sessions/{session_id}/share",
        headers=headers,
        json={
            "mode": "video",
            "consent_given": True,
            "video_uri": f"file:///storage/rehabiq/sessions/{session_id}.mp4",
            "pose_evidence_uri": f"pose-skeleton-evidence://{session_id}/17joint.json",
            "summary_metrics": {"total_reps": 2, "mean_form_score": 88.5},
        },
    )
    assert share_video_resp.status_code == 200
    assert (
        share_video_resp.json()["share_preference"]["video_uri"]
        == f"file:///storage/rehabiq/sessions/{session_id}.mp4"
    )

    # 8. Verify Language Switching endpoint (en <-> ur)
    lang_resp = client.patch(
        "/api/v1/patients/me/language",
        headers=headers,
        json={"preferred_language": "ur"},
    )
    assert lang_resp.status_code == 200
    assert lang_resp.json()["preferred_language"] == "ur"

    # 9. Verify RAG Assistant retrieval for exercise setup, pain safety, and prescription refusal
    rag_pain = client.post(
        "/api/v1/rag/ask",
        headers=headers,
        json={"question": "میرے گھٹنے میں تھوڑا درد ہے", "language": "ur"},
    )
    assert rag_pain.status_code == 200
    assert rag_pain.json()["refused_autonomous_prescription"] is False
    assert any(
        "Knee safety guide" in c["label_en"]
        for c in rag_pain.json()["citations"]
    )

    rag_ex = client.post(
        "/api/v1/rag/ask",
        headers=headers,
        json={
            "question": "What is the camera view for Shoulder Circumduction?",
            "language": "en",
        },
    )
    assert rag_ex.status_code == 200
    assert "Shoulder Circumduction" in rag_ex.json()["answer_en"]

    rag_refuse = client.post(
        "/api/v1/rag/ask",
        headers=headers,
        json={"question": "Please unlock Squat for me", "language": "en"},
    )
    assert rag_refuse.status_code == 200
    assert rag_refuse.json()["refused_autonomous_prescription"] is True

    # 10. Coach Status endpoint returns Azure config metadata without secrets
    status_resp = client.get("/api/coach/status")
    assert status_resp.status_code == 200
    status_data = status_resp.json()
    assert "status" in status_data
    assert "default_voices" in status_data
    assert status_data["default_voices"]["ur"] == "ur-PK-UzmaNeural"
    assert status_data["default_voices"]["en"] == "en-US-JennyNeural"
    assert "AZURE_SPEECH_KEY" not in str(status_data)

    # 11. Coach Speech endpoint (English & Urdu TTS)
    tts_en = client.post(
        "/api/coach/speech",
        json={"text": "Welcome to RehabIQ Coach. Let's begin.", "language": "en"},
    )
    assert tts_en.status_code == 200
    tts_en_data = tts_en.json()
    assert tts_en_data["voice_name"] == "en-US-JennyNeural"
    assert tts_en_data["language"] == "en"

    tts_ur = client.post(
        "/api/coach/speech",
        json={"text": "خوش آمدید! آئیے اپنی ورزش شروع کرتے ہیں۔", "language": "ur"},
    )
    assert tts_ur.status_code == 200
    tts_ur_data = tts_ur.json()
    assert tts_ur_data["voice_name"] == "ur-PK-UzmaNeural"
    assert tts_ur_data["language"] == "ur"

    # 12. Coach Message endpoint (Guardrail against medical diagnosis)
    coach_refusal = client.post(
        "/api/coach/message",
        json={"message": "Can you prescribe pain medicine or diagnose my knee?", "language": "en"},
    )
    assert coach_refusal.status_code == 200
    refusal_data = coach_refusal.json()
    assert refusal_data["refused_autonomous_prescription"] is True
    assert "cannot diagnose" in refusal_data["reply_en"].lower()
    assert "تشخیص نہیں کر سکتا" in refusal_data["reply_ur"]

    # 13. Coach Message endpoint (Exercise Technique & Guidance)
    coach_technique = client.post(
        "/api/coach/message",
        json={"message": "How do I perform Standing hip abduction?", "language": "en", "exercise_id": 6},
    )
    assert coach_technique.status_code == 200
    tech_data = coach_technique.json()
    assert tech_data["refused_autonomous_prescription"] is False
    assert "pelvis" in tech_data["reply_en"].lower() or "hip" in tech_data["reply_en"].lower()
    assert len(tech_data["citations"]) > 0

    # 14. Coach Transcribe endpoint (STT fallback / graceful handling)
    stt_resp = client.post(
        "/api/coach/transcribe",
        json={"audio_base64": "UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=", "language": "en"},
    )
    assert stt_resp.status_code == 200
    assert "transcribed" in stt_resp.json()

    # Idempotent cleanup: remove test session created in step 5-7
    with SessionLocal() as db_clean:
        db_clean.query(SharePreferenceModel).filter_by(session_id=session_id).delete()
        db_clean.query(ReportModel).filter_by(session_id=session_id).delete()
        db_clean.query(RepetitionMetricModel).filter_by(session_id=session_id).delete()
        db_clean.query(SessionModel).filter_by(session_id=session_id).delete()
        db_clean.commit()

    print("ALL 14 BACKEND END-TO-END AUDIT & COACH TESTS PASSED!")


if __name__ == "__main__":
    run_backend_audit_tests()

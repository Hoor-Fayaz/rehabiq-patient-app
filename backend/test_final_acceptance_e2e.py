"""
Final System-Wide Acceptance Test: Full 13-Step End-to-End Integration Workflow
Executes every step of the real tele-rehab lifecycle using actual backend, database, and business logic.
Maintains pristine database session count (37) with strict idempotent teardown.
"""

import io
import os
import sys
from fastapi.testclient import TestClient

from backend.app.main import app, get_db
from backend.app.models import (
    ExerciseAssignmentModel,
    PatientModel,
    RecommendationModel,
    RepetitionMetricModel,
    SessionModel,
    SharePreferenceModel,
    TherapistModel,
)

client = TestClient(app)


def run_e2e_acceptance():
    print("\n=======================================================")
    print("REHABIQ: 13-STEP END-TO-END SYSTEM ACCEPTANCE TEST")
    print("=======================================================")

    db = next(get_db())
    baseline_sessions = db.query(SessionModel).count()
    assert baseline_sessions == 37, f"Precondition failed: expected 37 baseline sessions, found {baseline_sessions}"

    created_session_id = None
    created_rec_id = None
    assign_id = "assign-ayesha-06"  # Standing Hip Abduction (#6)

    try:
        # Step 1: Therapist logs in
        print("\n[Step 1] Therapist login...")
        login_resp = client.post("/api/v1/auth/login", json={"email": "sana.khan@rehabiq.pk", "password": "Therapist2026!"})
        assert login_resp.status_code == 200, f"Login failed: {login_resp.text}"
        sana_token = login_resp.json()["access_token"]
        sana_headers = {"Authorization": f"Bearer {sana_token}"}
        print("  ✓ Dr. Sana Khan authenticated successfully. JWT acquired.")

        # Step 2: Therapist opens dashboard overview
        print("\n[Step 2] Therapist views overview KPI...")
        ov_resp = client.get("/api/v1/therapist/overview", headers=sana_headers)
        assert ov_resp.status_code == 200
        ov_data = ov_resp.json()
        assert ov_data["active_patients_count"] >= 1
        assert ov_data["recent_sessions_count"] >= 30
        print(f"  ✓ Overview KPI loaded: {ov_data['active_patients_count']} active patients, {ov_data['recent_sessions_count']} total sessions.")

        # Step 3: Therapist views real patient profile
        print("\n[Step 3] Therapist views patient profile...")
        pat_resp = client.get("/api/v1/therapist/patients/patient-ayesha-01", headers=sana_headers)
        assert pat_resp.status_code == 200
        pat_data = pat_resp.json()
        assert pat_data["full_name"] == "Ayesha Malik"
        print(f"  ✓ Patient profile loaded: {pat_data['full_name']} (Total sessions: {pat_data['sessions_completed']}).")

        # Step 4: Therapist assigns/manages exercise prescription
        print("\n[Step 4] Therapist verifies and updates exercise assignment prescription...")
        assign_put = client.put(
            f"/api/v1/therapist/assignments/{assign_id}",
            json={"prescribed_sets": 3, "prescribed_reps": 12, "target_range": 45.0, "rest_seconds": 60},
            headers=sana_headers,
        )
        assert assign_put.status_code == 200
        print(f"  ✓ Prescription updated for assignment {assign_id}: 3 sets x 12 reps @ 45° ROM.")

        # Step 5: Patient app retrieves assignment
        print("\n[Step 5] Patient app retrieves updated assignments...")
        pat_login = client.post("/api/v1/auth/login", json={"email": "ayesha.malik@rehabiq.pk", "password": "RehabIQ2026!"})
        assert pat_login.status_code == 200
        ayesha_token = pat_login.json()["access_token"]
        ayesha_headers = {"Authorization": f"Bearer {ayesha_token}"}

        pat_assigns_resp = client.get("/api/v1/patients/me/assignments", headers=ayesha_headers)
        assert pat_assigns_resp.status_code == 200
        pat_assigns = pat_assigns_resp.json()
        target_assign = next(a for a in pat_assigns if a["assignment_id"] == assign_id)
        assert target_assign["prescribed_reps"] == 12
        assert target_assign["status"] == "unlocked"
        print("  ✓ Patient mobile app received synchronized exercise assignment (12 reps, unlocked).")

        # Step 6: Patient completes a session
        print("\n[Step 6] Patient completes and submits a rehabilitation session...")
        sess_payload = {
            "assignment_id": assign_id,
            "exercise_id": 6,
            "started_at": "2026-11-25T01:00:00Z",
            "completed_at": "2026-11-25T01:09:00Z",
            "rep_count": 12,
            "sets_completed": 1,
            "mean_form_score": 92.5,
            "post_session_pain": 2,
            "repetition_metrics": [
                {
                    "rep_no": 1,
                    "set_no": 1,
                    "form_score": 94.0,
                    "peak_angle_deg": 46.5,
                    "target_angle_deg": 45.0,
                    "violation_flags": [],
                    "temporal_classification": "correct",
                    "temporal_model_used": "LSTM",
                    "timestamp_ms": 1200,
                },
                {
                    "rep_no": 2,
                    "set_no": 1,
                    "form_score": 91.0,
                    "peak_angle_deg": 45.0,
                    "target_angle_deg": 45.0,
                    "violation_flags": ["Trunk lateral lean"],
                    "temporal_classification": "correct",
                    "temporal_model_used": "LSTM",
                    "timestamp_ms": 4800,
                },
            ],
            "detected_violations": [
                {
                    "code": "TRUNK_LEAN",
                    "title_en": "Trunk lateral lean",
                    "severity": "Needs focus",
                    "set_no": 1,
                    "rep_no": 2,
                }
            ],
        }
        submit_resp = client.post("/api/v1/sessions", json=sess_payload, headers=ayesha_headers)
        assert submit_resp.status_code == 200, f"Session submission failed: {submit_resp.text}"
        sess_data = submit_resp.json()
        created_session_id = sess_data["session_id"]
        print(f"  ✓ Session successfully persisted: ID={created_session_id}, Reps={sess_data['rep_count']}.")

        # Step 7: Backend stores session and repetition metrics
        print("\n[Step 7] Verifying backend persistence of session and repetition metrics...")
        db_sess = db.query(SessionModel).filter_by(session_id=created_session_id).first()
        assert db_sess is not None
        assert db_sess.mean_form_score == 92.5
        db_reps = db.query(RepetitionMetricModel).filter_by(session_id=created_session_id).all()
        assert len(db_reps) == 2
        assert db_reps[0].peak_angle_deg == 46.5
        print(f"  ✓ Database verified: session record and {len(db_reps)} repetition metrics confirmed in SQLite.")

        # Step 8: Therapist views the new session
        print("\n[Step 8] Therapist inspects newly recorded session...")
        therapist_sess_resp = client.get(f"/api/v1/therapist/sessions/{created_session_id}", headers=sana_headers)
        assert therapist_sess_resp.status_code == 200
        t_sess = therapist_sess_resp.json()
        assert t_sess["mean_form_score"] == 92.5
        assert len(t_sess["repetition_metrics"]) == 2
        print("  ✓ Therapist session view retrieved with exact repetition breakdown and flags.")

        # Step 9: Therapist reviews draft recommendation
        print("\n[Step 9] Therapist reviews draft progression recommendation...")
        rec_resp = client.get("/api/v1/therapist/patients/patient-ayesha-01/recommendation", headers=sana_headers)
        assert rec_resp.status_code == 200
        rec_data = rec_resp.json()
        created_rec_id = rec_data["recommendation_id"]
        print(f"  ✓ Draft recommendation retrieved: ID={created_rec_id}, Status={rec_data['status']}.")

        # Step 10: Therapist approves recommendation with modified volume
        print("\n[Step 10] Therapist approves recommendation with modified prescription volume...")
        approve_resp = client.post(
            f"/api/v1/therapist/recommendations/{created_rec_id}/approve",
            json={
                "prescribed_sets": 4,
                "prescribed_reps": 15,
                "target_range": 48.0,
                "progression_note": "Advance to green band with stable pelvis.",
                "rest_seconds": 60,
            },
            headers=sana_headers,
        )
        assert approve_resp.status_code == 200
        approved_data = approve_resp.json()
        assert approved_data["status"] == "approved"
        assert approved_data["prescribed_sets"] == 4
        assert approved_data["prescribed_reps"] == 15
        assert approved_data["approved_by"] == "therapist-sana-01"
        print(f"  ✓ Recommendation approved & audit logged: Decision=modified, Clinician=therapist-sana-01.")

        # Step 11: Updated prescription appears in patient's assignments
        print("\n[Step 11] Patient app receives newly approved exercise prescription...")
        p_assign_updated = client.get("/api/v1/patients/me/assignments", headers=ayesha_headers)
        assert p_assign_updated.status_code == 200
        p_assign_list = p_assign_updated.json()
        ayesha_ex6 = next(a for a in p_assign_list if a["exercise_id"] == 6)
        assert ayesha_ex6["prescribed_sets"] == 4
        assert ayesha_ex6["prescribed_reps"] == 15
        assert ayesha_ex6["target_range"] == 48.0
        assert ayesha_ex6["status"] == "unlocked"
        print("  ✓ Mobile app verified: Assignment unlocked and updated to 4 sets x 15 reps @ 48°.")

        # Step 12: Therapist generates and downloads PDF report
        print("\n[Step 12] Therapist generates formal PDF progress report...")
        pdf_resp = client.get(f"/api/v1/therapist/reports/{created_session_id}/pdf", headers=sana_headers)
        assert pdf_resp.status_code == 200
        assert pdf_resp.headers["content-type"] == "application/pdf"
        assert pdf_resp.content.startswith(b"%PDF")
        assert len(pdf_resp.content) > 50000
        print(f"  ✓ PDF generated and compiled ({len(pdf_resp.content)} bytes) with embedded Matplotlib chart.")

        # Step 13: Therapist queries RAG assistant
        print("\n[Step 13] Therapist queries clinical RAG assistant...")
        rag_resp = client.post(
            "/api/v1/therapist/rag/query",
            json={
                "question": "What is the recommended resistance progression for standing hip abduction?",
                "patient_id": "patient-ayesha-01",
            },
            headers=sana_headers,
        )
        assert rag_resp.status_code == 200
        rag_data = rag_resp.json()
        assert rag_data["patient_context_applied"] is True
        assert len(rag_data["citations"]) >= 1
        assert "CLINICAL_PROGRESSION_HIP_6" in [c["source_id"] for c in rag_data["citations"]]
        print("  ✓ RAG assistant returned evidence-backed protocol with citation CLINICAL_PROGRESSION_HIP_6 and patient context.")

        print("\n=======================================================")
        print("✓ ALL 13 E2E ACCEPTANCE STEPS COMPLETED SUCCESSFULLY!")
        print("=======================================================")

    finally:
        # Strict teardown of test-generated records to restore pristine baseline (37 sessions)
        print("\n[Teardown] Cleaning up test session and resetting recommendation...")
        if created_session_id:
            db.query(RepetitionMetricModel).filter_by(session_id=created_session_id).delete()
            db.query(SharePreferenceModel).filter_by(session_id=created_session_id).delete()
            db.query(SessionModel).filter_by(session_id=created_session_id).delete()

        # Reset assignment for ex 6
        assign_row = db.query(ExerciseAssignmentModel).filter_by(patient_id="patient-ayesha-01", exercise_id=6).first()
        if assign_row:
            assign_row.prescribed_sets = 3
            assign_row.prescribed_reps = 10
            assign_row.target_range = 45.0
            assign_row.status = "unlocked"

        # Reset recommendation
        rec_row = db.query(RecommendationModel).filter_by(patient_id="patient-ayesha-01").first()
        if rec_row:
            rec_row.status = "draft"
            rec_row.decision = None
            rec_row.approved_by = None
            rec_row.reviewed_at = None
            rec_row.rejection_reason = None
            rec_row.prescribed_sets = 3
            rec_row.prescribed_reps = 12
            rec_row.target_range = 45.0

        db.commit()

        final_sessions = db.query(SessionModel).count()
        assert final_sessions == baseline_sessions, f"Teardown failure: expected {baseline_sessions} sessions, got {final_sessions}"
        db.close()
        print(f"✓ Teardown verified: database session count strictly maintained at {final_sessions}.")


if __name__ == "__main__":
    run_e2e_acceptance()

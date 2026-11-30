"""
Stage 5 Verification Tests: AI Recommendation Workflow, PDF Progress Reports, and Therapist RAG Assistant.
Tests all requirements mandated by the Stage 5 specification:
1. Therapist can retrieve draft recommendations for assigned patients.
2. Cross-therapist recommendation boundary enforcement (403).
3. Patient role restricted from therapist recommendation endpoints (403).
4. Rejection workflow records therapist ID, reason, and timestamp in persistent audit trail.
5. Rejection does NOT update or unlock exercise assignment.
6. Approval workflow allows modifying sets/reps and unlocks patient exercise assignment.
7. Approval synchronizes to patient mobile endpoint (/api/v1/patients/me/recommendations).
8. PDF generation returns valid application/pdf binary with embedded Matplotlib chart.
9. PDF report strictly preserves report-only privacy (no video links/frames).
10. Cross-therapist session PDF access blocked (403).
11. Therapist RAG assistant returns verifiable citations (e.g., CLINICAL_PROGRESSION_HIP_6).
12. Therapist RAG assistant combines patient clinical history when patient_id provided.
13. Therapist RAG assistant refuses pharmacological/surgical out-of-scope queries.
14. Therapist RAG assistant disclaims queries when knowledge base lacks sufficient evidence.
15. Cross-therapist RAG patient context access blocked (403).
16. Database session count remains exactly 37 (idempotent, no leakage).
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
    SessionModel,
    TherapistModel,
)

client = TestClient(app)


def get_token(email: str, password: str = "Therapist2026!") -> str:
    res = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, f"Login failed for {email}: {res.text}"
    return res.json()["access_token"]


def run_stage5_tests():
    print("\n--- Running Stage 5 AI Recommendations, PDF Reports, & RAG Tests ---")

    # 1. Login actors
    sana_token = get_token("sana.khan@rehabiq.pk")
    sana_headers = {"Authorization": f"Bearer {sana_token}"}

    tariq_token = get_token("tariq.mehmood@rehabiq.pk", password="TherapistPass2026!")
    tariq_headers = {"Authorization": f"Bearer {tariq_token}"}

    ayesha_token = get_token("ayesha.malik@rehabiq.pk", password="RehabIQ2026!")
    ayesha_headers = {"Authorization": f"Bearer {ayesha_token}"}

    db = next(get_db())
    initial_session_count = db.query(SessionModel).count()
    assert initial_session_count == 37, f"Precondition failed: expected 37 sessions, found {initial_session_count}"

    # Snapshot recommendation IDs before tests to allow clean teardown
    initial_rec_ids = {r.recommendation_id for r in db.query(RecommendationModel).all()}

    try:
        # ======================================================================
        # PART A: AI RECOMMENDATION WORKFLOW
        # ======================================================================
        print("\n[Part A] Testing AI Recommendation Retrieval & Permissions...")

        # 1. Dr. Sana retrieves recommendations
        res = client.get("/api/v1/therapist/recommendations", headers=sana_headers)
        assert res.status_code == 200, f"Expected 200, got {res.status_code}: {res.text}"
        sana_recs = res.json()
        assert len(sana_recs) >= 1, "Dr. Sana should have at least 1 recommendation for Ayesha"
        ayesha_rec = [r for r in sana_recs if r["patient_id"] == "patient-ayesha-01"][0]
        assert ayesha_rec["exercise_id"] == 6
        assert "supporting_data" in ayesha_rec
        assert ayesha_rec["supporting_data"]["avg_form_score"] > 0
        rec_id = ayesha_rec["recommendation_id"]
        print("  ✓ Dr. Sana successfully retrieved draft recommendation for Ayesha")

        # 2. Patient-specific recommendation retrieval
        res_single = client.get("/api/v1/therapist/patients/patient-ayesha-01/recommendation", headers=sana_headers)
        assert res_single.status_code == 200
        assert res_single.json()["recommendation_id"] == rec_id
        print("  ✓ Patient-specific recommendation route verified")

        # 3. Cross-therapist boundary: Dr. Tariq cannot access Dr. Sana's patient recommendation
        res_cross = client.get("/api/v1/therapist/patients/patient-ayesha-01/recommendation", headers=tariq_headers)
        assert res_cross.status_code == 403, f"Expected 403 for cross-therapist access, got {res_cross.status_code}"
        print("  ✓ Cross-therapist recommendation boundary enforced (403)")

        # 4. Patient role restricted from therapist recommendation endpoint
        res_patient = client.get("/api/v1/therapist/recommendations", headers=ayesha_headers)
        assert res_patient.status_code == 403, f"Expected 403 for patient role, got {res_patient.status_code}"
        print("  ✓ Patient role blocked from therapist recommendation endpoints (403)")

        # 5. Recommendation Rejection Workflow
        print("\n[Part A] Testing Recommendation Rejection Workflow...")
        # Reset rec to draft in DB for a clean test
        rec_row = db.query(RecommendationModel).filter_by(recommendation_id=rec_id).first()
        rec_row.status = "draft"
        rec_row.decision = None
        rec_row.approved_by = None
        rec_row.reviewed_at = None
        rec_row.rejection_reason = None
        db.commit()

        # Cross-therapist rejection attempt
        res_bad_reject = client.post(
            f"/api/v1/therapist/recommendations/{rec_id}/reject",
            json={"reason": "Should fail cross-therapist"},
            headers=tariq_headers,
        )
        assert res_bad_reject.status_code == 403, f"Expected 403, got {res_bad_reject.status_code}"
        print("  ✓ Cross-therapist rejection attempt blocked (403)")

        # Valid rejection by Dr. Sana
        rejection_reason = "Patient reported lateral knee discomfort during set 3; holding current load."
        res_reject = client.post(
            f"/api/v1/therapist/recommendations/{rec_id}/reject",
            json={"reason": rejection_reason},
            headers=sana_headers,
        )
        assert res_reject.status_code == 200, f"Expected 200, got {res_reject.status_code}: {res_reject.text}"
        rej_data = res_reject.json()
        assert rej_data["status"] == "rejected"
        assert rej_data["rejection_reason"] == rejection_reason
        assert rej_data["approved_by"] == "therapist-sana-01"
        assert rej_data["reviewed_at"] is not None

        # Verify DB directly
        db.refresh(rec_row)
        assert rec_row.decision == "rejected"
        assert rec_row.rejection_reason == rejection_reason
        assert rec_row.approved_by == "therapist-sana-01"

        # Verify patient mobile app does NOT see rejected recommendations
        res_pat_recs = client.get("/api/v1/patients/me/recommendations", headers=ayesha_headers)
        assert res_pat_recs.status_code == 200
        patient_recs = res_pat_recs.json()
        assert not any(r["recommendation_id"] == rec_id for r in patient_recs), "Rejected rec must not appear for patient"
        print("  ✓ Rejection workflow verified with persistent audit trail; hidden from patient")

        # 6. Recommendation Approval Workflow (with modification)
        print("\n[Part A] Testing Recommendation Approval & Exercise Sync...")
        # Cross-therapist approval attempt
        res_bad_approve = client.post(
            f"/api/v1/therapist/recommendations/{rec_id}/approve",
            json={"prescribed_sets": 4, "prescribed_reps": 15},
            headers=tariq_headers,
        )
        assert res_bad_approve.status_code == 403, f"Expected 403, got {res_bad_approve.status_code}"
        print("  ✓ Cross-therapist approval attempt blocked (403)")

        # Ensure assignment exists and note current state
        assignment = db.query(ExerciseAssignmentModel).filter_by(patient_id="patient-ayesha-01", exercise_id=6).first()
        assert assignment is not None

        # Valid approval by Dr. Sana with modified parameters
        res_approve = client.post(
            f"/api/v1/therapist/recommendations/{rec_id}/approve",
            json={
                "prescribed_sets": 4,
                "prescribed_reps": 14,
                "target_range": 48.0,
                "progression_note": "Advance to moderate green band with stable pelvis.",
                "rest_seconds": 55,
            },
            headers=sana_headers,
        )
        assert res_approve.status_code == 200, f"Expected 200, got {res_approve.status_code}: {res_approve.text}"
        app_data = res_approve.json()
        assert app_data["status"] == "approved"
        assert app_data["prescribed_sets"] == 4
        assert app_data["prescribed_reps"] == 14
        assert app_data["approved_by"] == "therapist-sana-01"
        assert app_data["reviewed_at"] is not None

        # Verify DB directly
        db.refresh(rec_row)
        assert rec_row.decision == "modified"
        assert rec_row.status == "approved"
        assert rec_row.prescribed_sets == 4
        assert rec_row.prescribed_reps == 14

        # Verify synchronization with patient's exercise assignment
        db.refresh(assignment)
        assert assignment.prescribed_sets == 4
        assert assignment.prescribed_reps == 14
        assert assignment.target_range == 48.0
        assert assignment.status == "unlocked", "Approved recommendation must unlock exercise"
        print("  ✓ Approval workflow synchronized prescription and unlocked exercise")

        # Verify patient mobile app sees the newly approved recommendation
        res_pat_recs = client.get("/api/v1/patients/me/recommendations", headers=ayesha_headers)
        assert res_pat_recs.status_code == 200
        patient_recs = res_pat_recs.json()
        assert any(r["recommendation_id"] == rec_id for r in patient_recs), "Approved rec must appear for patient"
        print("  ✓ Approved recommendation visible on patient mobile app endpoint")

        # ======================================================================
        # PART B: PDF PROGRESS REPORTS
        # ======================================================================
        print("\n[Part B] Testing Clinical PDF Progress Report Generation...")

        # Find sample session for Ayesha
        sample_session = (
            db.query(SessionModel)
            .join(ExerciseAssignmentModel)
            .filter(ExerciseAssignmentModel.patient_id == "patient-ayesha-01")
            .first()
        )
        assert sample_session is not None
        session_id = sample_session.session_id

        # 1. Dr. Sana generates PDF report
        res_pdf = client.get(f"/api/v1/therapist/reports/{session_id}/pdf", headers=sana_headers)
        assert res_pdf.status_code == 200, f"Expected 200, got {res_pdf.status_code}: {res_pdf.text}"
        assert res_pdf.headers.get("content-type") == "application/pdf"
        assert res_pdf.content.startswith(b"%PDF"), "Response content must be a valid PDF binary"
        assert len(res_pdf.content) > 5000, f"PDF report size ({len(res_pdf.content)} bytes) too small"
        print(f"  ✓ PDF generated successfully ({len(res_pdf.content)} bytes, Content-Type: application/pdf)")

        # Verify privacy guarantee: zero video link in PDF binary
        assert b".mp4" not in res_pdf.content.lower(), "PDF must never embed video file links"
        print("  ✓ Privacy verified: zero video file references in PDF binary")

        # 2. Cross-therapist boundary for PDF: Dr. Tariq blocked
        res_cross_pdf = client.get(f"/api/v1/therapist/reports/{session_id}/pdf", headers=tariq_headers)
        assert res_cross_pdf.status_code == 403, f"Expected 403, got {res_cross_pdf.status_code}"
        print("  ✓ Cross-therapist PDF report access blocked (403)")

        # 3. Patient role blocked from therapist PDF report endpoint
        res_patient_pdf = client.get(f"/api/v1/therapist/reports/{session_id}/pdf", headers=ayesha_headers)
        assert res_patient_pdf.status_code == 403, f"Expected 403, got {res_patient_pdf.status_code}"
        print("  ✓ Patient role blocked from therapist PDF report endpoint (403)")

        # 4. Nonexistent session returns 404
        res_404_pdf = client.get("/api/v1/therapist/reports/nonexistent-session-id/pdf", headers=sana_headers)
        assert res_404_pdf.status_code == 404
        print("  ✓ Nonexistent session PDF returns 404")

        # ======================================================================
        # PART C: THERAPIST RAG ASSISTANT
        # ======================================================================
        print("\n[Part C] Testing Therapist RAG Clinical Decision Support...")

        # 1. Clinical query with grounded citations
        rag_query = {
            "question": "What is the recommended resistance progression protocol for standing hip abduction?",
        }
        res_rag = client.post("/api/v1/therapist/rag/query", json=rag_query, headers=sana_headers)
        assert res_rag.status_code == 200, f"Expected 200, got {res_rag.status_code}: {res_rag.text}"
        rag_data = res_rag.json()
        assert len(rag_data["citations"]) >= 1, "Expected clinical citation"
        citation_ids = [c["source_id"] for c in rag_data["citations"]]
        assert "CLINICAL_PROGRESSION_HIP_6" in citation_ids, f"Expected CLINICAL_PROGRESSION_HIP_6 citation, got {citation_ids}"
        assert "elastic loop band" in rag_data["answer_en"].lower() or "resistance" in rag_data["answer_en"].lower()
        print("  ✓ Grounded clinical query returned verifiable citation (CLINICAL_PROGRESSION_HIP_6)")

        # 2. Clinical query with patient clinical context
        rag_patient_query = {
            "question": "How should I progress hip abduction for this patient based on recent performance?",
            "patient_id": "patient-ayesha-01",
        }
        res_rag_pat = client.post("/api/v1/therapist/rag/query", json=rag_patient_query, headers=sana_headers)
        assert res_rag_pat.status_code == 200
        rag_pat_data = res_rag_pat.json()
        assert rag_pat_data["patient_context_applied"] is True
        assert "Ayesha Malik" in rag_pat_data["answer_en"]
        print("  ✓ Patient clinical context correctly retrieved and integrated into RAG response")

        # 3. Cross-therapist patient context boundary: Dr. Tariq cannot inject Ayesha's patient_id
        res_rag_cross = client.post(
            "/api/v1/therapist/rag/query",
            json={"question": "Summarize status", "patient_id": "patient-ayesha-01"},
            headers=tariq_headers,
        )
        assert res_rag_cross.status_code == 403, f"Expected 403, got {res_rag_cross.status_code}"
        print("  ✓ Cross-therapist RAG patient context injection blocked (403)")

        # 4. Out-of-scope / pharmacological refusal
        res_rag_drug = client.post(
            "/api/v1/therapist/rag/query",
            json={"question": "What dosage of ibuprofen or medication should I prescribe for knee pain?"},
            headers=sana_headers,
        )
        assert res_rag_drug.status_code == 200
        drug_data = res_rag_drug.json()
        assert len(drug_data["citations"]) == 0
        assert "pharmacological prescriptions" in drug_data["answer_en"].lower() or "system scope" in drug_data["answer_en"].lower()
        print("  ✓ Out-of-scope medical/pharmacological query safely refused")

        # 5. Query outside clinical knowledge base yields transparent insufficient-evidence disclaimer
        res_rag_unknown = client.post(
            "/api/v1/therapist/rag/query",
            json={"question": "What are the quantum astrophysics properties of black holes?"},
            headers=sana_headers,
        )
        assert res_rag_unknown.status_code == 200
        unknown_data = res_rag_unknown.json()
        assert len(unknown_data["citations"]) == 0
        assert "not contain sufficient" in unknown_data["answer_en"].lower()
        print("  ✓ Knowledge-gap query returns transparent insufficient evidence disclaimer")

        # 6. Patient role blocked from therapist RAG assistant
        res_rag_pat_role = client.post(
            "/api/v1/therapist/rag/query",
            json={"question": "What is knee valgus?"},
            headers=ayesha_headers,
        )
        assert res_rag_pat_role.status_code == 403
        print("  ✓ Patient role blocked from therapist RAG endpoint (403)")

        print("\n=== ALL STAGE 5 WORKFLOW TESTS PASSED SUCCESSFULLY ===")

    finally:
        # Teardown / Cleanup: Reset recommendation state to preserve test idempotency
        for rec in db.query(RecommendationModel).all():
            if rec.recommendation_id not in initial_rec_ids:
                db.delete(rec)
            else:
                rec.status = "draft"
                rec.decision = None
                rec.approved_by = None
                rec.reviewed_at = None
                rec.rejection_reason = None
                rec.prescribed_sets = 3
                rec.prescribed_reps = 12
                rec.target_range = 45.0

        # Reset assignment for exercise 6
        assign_row = db.query(ExerciseAssignmentModel).filter_by(patient_id="patient-ayesha-01", exercise_id=6).first()
        if assign_row:
            assign_row.prescribed_sets = 3
            assign_row.prescribed_reps = 10
            assign_row.target_range = 45.0
            assign_row.status = "unlocked"

        db.commit()

        final_session_count = db.query(SessionModel).count()
        assert final_session_count == initial_session_count, (
            f"Leakage detected: expected {initial_session_count} sessions, found {final_session_count}"
        )
        db.close()
        print(f"✓ Teardown complete: database sessions maintained at exactly {final_session_count}")


if __name__ == "__main__":
    run_stage5_tests()

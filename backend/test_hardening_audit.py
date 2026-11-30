"""
Hardening & Compliance Audit Tests:
1. Append-only recommendation decision history preservation (no overwrites across multiple reviews).
2. Production JWT secret and CORS strict validation (fails closed in production).
3. RAG citation source document resolution & out-of-scope query rejection.
4. Database invariant preservation (37 sessions, 81 metrics).
"""

import os
import subprocess
import sys
import uuid
from fastapi.testclient import TestClient

from backend.app.main import (
    app,
    get_db,
    THERAPIST_CLINICAL_KNOWLEDGE,
    CURATED_KNOWLEDGE_BASE_DOCS,
)
from backend.app.models import (
    ExerciseAssignmentModel,
    PatientModel,
    RecommendationDecisionHistoryModel,
    RecommendationModel,
    RepetitionMetricModel,
    SessionModel,
    TherapistModel,
)

client = TestClient(app)


def get_token(email: str, password: str = "Therapist2026!") -> str:
    res = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, f"Login failed for {email}: {res.text}"
    return res.json()["access_token"]


def run_hardening_audit():
    print("\n=======================================================")
    print("REHABIQ: HARDENING & FYP COMPLIANCE AUDIT TEST SUITE")
    print("=======================================================")

    db = next(get_db())
    initial_sessions = db.query(SessionModel).count()
    initial_metrics = db.query(RepetitionMetricModel).count()
    assert initial_sessions == 37, f"Invariant error: expected 37 sessions, found {initial_sessions}"
    assert initial_metrics == 81, f"Invariant error: expected 81 metrics, found {initial_metrics}"

    sana_token = get_token("sana.khan@rehabiq.pk")
    sana_headers = {"Authorization": f"Bearer {sana_token}"}

    tariq_token = get_token("tariq.mehmood@rehabiq.pk", password="TherapistPass2026!")
    tariq_headers = {"Authorization": f"Bearer {tariq_token}"}

    created_history_ids = []

    try:
        # ======================================================================
        # PART 1: APPEND-ONLY RECOMMENDATION DECISION AUDIT TRAIL
        # ======================================================================
        print("\n[Part 1] Testing Append-Only Recommendation Decision History...")

        # 1. Fetch draft recommendation for Ayesha
        res_rec = client.get("/api/v1/therapist/patients/patient-ayesha-01/recommendation", headers=sana_headers)
        assert res_rec.status_code == 200
        rec_id = res_rec.json()["recommendation_id"]

        # Clean history for this test recommendation
        db.query(RecommendationDecisionHistoryModel).filter_by(recommendation_id=rec_id).delete()
        db.commit()

        # Step 1A: First decision - REJECT with clinical reason
        rejection_reason_1 = "Patient reported mild discomfort during eccentric descent; holding volume."
        res_rej1 = client.post(
            f"/api/v1/therapist/recommendations/{rec_id}/reject",
            json={"reason": rejection_reason_1},
            headers=sana_headers,
        )
        assert res_rej1.status_code == 200
        data_rej1 = res_rej1.json()
        assert data_rej1["status"] == "rejected"
        assert len(data_rej1["decision_history"]) == 1
        h1 = data_rej1["decision_history"][0]
        assert h1["decision"] == "rejected"
        assert h1["rejection_reason"] == rejection_reason_1
        created_history_ids.append(h1["history_id"])
        print("  ✓ Decision 1 logged: Rejected with clinical reason preserved in history.")

        # Step 1B: Second decision - Re-evaluate and APPROVE with modified parameters
        res_app2 = client.post(
            f"/api/v1/therapist/recommendations/{rec_id}/approve",
            json={"prescribed_sets": 4, "prescribed_reps": 12, "target_range": 46.0},
            headers=sana_headers,
        )
        assert res_app2.status_code == 200
        data_app2 = res_app2.json()
        assert data_app2["status"] == "approved"
        assert data_app2["decision"] == "modified"
        assert len(data_app2["decision_history"]) == 2
        h2 = data_app2["decision_history"][0]  # Order is desc (newest first)
        assert h2["decision"] == "modified"
        assert h2["previous_status"] == "rejected"
        assert h2["new_status"] == "approved"
        created_history_ids.append(h2["history_id"])
        print("  ✓ Decision 2 logged: Modified & Approved appended without overwriting rejection.")

        # Step 1C: Third decision - Further clinical modification and re-approval
        res_app3 = client.post(
            f"/api/v1/therapist/recommendations/{rec_id}/approve",
            json={"prescribed_sets": 4, "prescribed_reps": 15, "target_range": 50.0},
            headers=sana_headers,
        )
        assert res_app3.status_code == 200
        data_app3 = res_app3.json()
        assert len(data_app3["decision_history"]) == 3
        h3 = data_app3["decision_history"][0]
        assert h3["decision"] == "modified"
        created_history_ids.append(h3["history_id"])
        print("  ✓ Decision 3 logged: Third revision appended. Total history records: 3.")

        # Verify through dedicated history endpoint
        res_hist = client.get(f"/api/v1/therapist/recommendations/{rec_id}/history", headers=sana_headers)
        assert res_hist.status_code == 200
        hist_list = res_hist.json()
        assert len(hist_list) == 3

        # Verify historical permanence: Decision 1's rejection reason is completely preserved!
        oldest_decision = hist_list[-1]
        assert oldest_decision["decision"] == "rejected"
        assert oldest_decision["rejection_reason"] == rejection_reason_1
        print("  ✓ Audit trail verified: Original rejection reason cannot be overwritten or erased.")

        # Cross-therapist boundary on history
        res_cross_hist = client.get(f"/api/v1/therapist/recommendations/{rec_id}/history", headers=tariq_headers)
        assert res_cross_hist.status_code == 403
        print("  ✓ Cross-therapist recommendation history access blocked (403).")

        # ======================================================================
        # PART 2: PRODUCTION JWT & CORS SECURITY FAIL-SAFE VALIDATION
        # ======================================================================
        print("\n[Part 2] Testing Production Security Fail-Safe Guards...")

        # Test A: Production mode with missing JWT secret must fail
        cmd_no_secret = [
            sys.executable,
            "-c",
            "import os; os.environ['REHABIQ_ENV']='production'; os.environ.pop('REHABIQ_JWT_SECRET', None); from backend.app.main import app",
        ]
        proc_a = subprocess.run(cmd_no_secret, cwd=os.path.dirname(os.path.dirname(__file__)), capture_output=True, text=True)
        assert proc_a.returncode != 0
        assert "FATAL PRODUCTION SECURITY ERROR" in proc_a.stderr or "REHABIQ_JWT_SECRET" in proc_a.stderr
        print("  ✓ Production startup fails closed when REHABIQ_JWT_SECRET is missing.")

        # Test B: Production mode with development fallback secret must fail
        cmd_fallback_secret = [
            sys.executable,
            "-c",
            "import os; os.environ['REHABIQ_ENV']='production'; os.environ['REHABIQ_JWT_SECRET']='rehabiq-fyp-2026-jwt-secret-key-hs256-min32bytes'; from backend.app.main import app",
        ]
        proc_b = subprocess.run(cmd_fallback_secret, cwd=os.path.dirname(os.path.dirname(__file__)), capture_output=True, text=True)
        assert proc_b.returncode != 0
        assert "FATAL PRODUCTION SECURITY ERROR" in proc_b.stderr
        print("  ✓ Production startup fails closed when development fallback secret is detected.")

        # Test C: Production mode with wildcard CORS must fail
        cmd_bad_cors = [
            sys.executable,
            "-c",
            "import os; os.environ['REHABIQ_ENV']='production'; os.environ['REHABIQ_JWT_SECRET']='production-super-secret-key-32bytes-min!'; os.environ['CORS_ORIGINS']='*'; from backend.app.main import app",
        ]
        proc_c = subprocess.run(cmd_bad_cors, cwd=os.path.dirname(os.path.dirname(__file__)), capture_output=True, text=True)
        assert proc_c.returncode != 0
        assert "FATAL PRODUCTION SECURITY ERROR" in proc_c.stderr or "CORS_ORIGINS" in proc_c.stderr
        print("  ✓ Production startup fails closed when CORS contains wildcard '*'.")

        # ======================================================================
        # PART 3: RAG ARCHITECTURE & CITATION TRUTH VERIFICATION
        # ======================================================================
        print("\n[Part 3] Testing RAG Citation Integrity & Source Document Resolution...")

        # Verify all 18 documents have valid identifiers and sections
        all_docs = THERAPIST_CLINICAL_KNOWLEDGE + CURATED_KNOWLEDGE_BASE_DOCS
        assert len(all_docs) == 18, f"Expected 18 curated protocol documents, found {len(all_docs)}"

        doc_keys = {d.get("source_id") or d.get("doc_id") for d in all_docs}
        assert None not in doc_keys
        print(f"  ✓ Verified {len(doc_keys)} curated clinical protocol documents in knowledge base.")

        # Query supported question
        res_q1 = client.post(
            "/api/v1/therapist/rag/query",
            json={"question": "What is the recommended range and camera view for shoulder abduction?"},
            headers=sana_headers,
        )
        assert res_q1.status_code == 200
        data_q1 = res_q1.json()
        assert len(data_q1["citations"]) >= 1
        for cit in data_q1["citations"]:
            assert cit["source_id"] in doc_keys, f"Citation {cit['source_id']} does not resolve to an actual source document!"
        print("  ✓ RAG query returned citation that successfully resolves to genuine source document.")

        # Query out-of-scope question
        res_q2 = client.post(
            "/api/v1/therapist/rag/query",
            json={"question": "Can you prescribe a surgical ligament replacement procedure?"},
            headers=sana_headers,
        )
        assert res_q2.status_code == 200
        data_q2 = res_q2.json()
        assert len(data_q2["citations"]) == 0
        assert "outside the system scope" in data_q2["answer_en"].lower() or "clinical assistant provides" in data_q2["answer_en"].lower()
        print("  ✓ Out-of-scope surgical query correctly intercepted with safety disclaimer and zero citations.")

        print("\n=======================================================")
        print("✓ ALL HARDENING & COMPLIANCE AUDIT CHECKS PASSED!")
        print("=======================================================")

    finally:
        # Reset recommendation and clean history records created in this test run
        for h_id in created_history_ids:
            db.query(RecommendationDecisionHistoryModel).filter_by(history_id=h_id).delete()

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

        # Reset assignment for ex 6
        assign_row = db.query(ExerciseAssignmentModel).filter_by(patient_id="patient-ayesha-01", exercise_id=6).first()
        if assign_row:
            assign_row.prescribed_sets = 3
            assign_row.prescribed_reps = 10
            assign_row.target_range = 45.0
            assign_row.status = "unlocked"

        db.commit()

        final_sessions = db.query(SessionModel).count()
        final_metrics = db.query(RepetitionMetricModel).count()
        assert final_sessions == initial_sessions, f"Leakage detected: expected {initial_sessions} sessions, got {final_sessions}"
        assert final_metrics == initial_metrics, f"Leakage detected: expected {initial_metrics} metrics, got {final_metrics}"
        db.close()
        print(f"✓ Invariants verified: exactly {final_sessions} sessions and {final_metrics} repetition metrics maintained.")


if __name__ == "__main__":
    run_hardening_audit()

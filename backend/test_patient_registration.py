"""
Therapist-Led Patient Registration Verification Tests:
Verifies all 10 required test cases:
1. Therapist successfully registers a new patient (201 Created, zero auto-assigned exercises, no password_hash exposed).
2. Newly registered patient can authenticate via existing patient login API (role='patient').
3. Patient appears in the therapist's patient list and dashboard overview.
4. Duplicate email is rejected with HTTP 409 Conflict (including case-insensitive and therapist email collision).
5. Patient is automatically associated with the authenticated therapist (spoofed therapist_id ignored).
6. Patient password is stored as a bcrypt hash (never plaintext).
7. Patient cannot access therapist endpoints (403 Forbidden).
8. Another therapist cannot access the new patient's records (403 Forbidden) or see them in list.
9. Existing Ayesha Malik records remain completely unchanged.
10. Newly registered patient can receive exercise assignments via existing assignment API.
"""

import uuid
from fastapi.testclient import TestClient

from backend.app.main import app, get_db
from backend.app.models import (
    ExerciseAssignmentModel,
    PatientModel,
    RepetitionMetricModel,
    SessionModel,
)

client = TestClient(app)


def login_token(email: str, password: str) -> dict:
    res = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, f"Login failed for {email}: {res.status_code}"
    return res.json()


def run_patient_registration_tests():
    print("\n--- Running Therapist-Led Patient Registration & Security Tests ---")

    sana_headers = {
        "Authorization": f"Bearer {login_token('sana.khan@rehabiq.pk', 'Therapist2026!')['access_token']}"
    }
    tariq_headers = {
        "Authorization": f"Bearer {login_token('tariq.mehmood@rehabiq.pk', 'TherapistPass2026!')['access_token']}"
    }

    db = next(get_db())
    baseline_sessions = db.query(SessionModel).count()
    baseline_metrics = db.query(RepetitionMetricModel).count()
    ayesha_before = db.query(PatientModel).filter_by(patient_id="patient-ayesha-01").first()
    assert ayesha_before is not None
    ayesha_assigns_before = (
        db.query(ExerciseAssignmentModel)
        .filter_by(patient_id="patient-ayesha-01")
        .count()
    )

    test_email = f"test.reg.{uuid.uuid4().hex[:8]}@rehabiq.test"
    test_password = "TestPatient2026!"
    created_patient_id = None

    try:
        # 1. Therapist registers a new patient (also attempt therapist_id spoofing -> must be ignored)
        payload = {
            "full_name": "QA Test Patient",
            "email": test_email,
            "password": test_password,
            "age": 32,
            "gender": "Male",
            "condition": "Rotator Cuff Tendinopathy",
            "phone_number": "+92-300-5550199",
            "medical_notes": "Synthetic test patient for registration verification.",
            "emergency_contact": "Test Contact +92-300-5550100",
            "rehabilitation_goals": "Pain-free overhead elevation to 120 degrees.",
            "therapist_id": "therapist-other-02",  # Attempted spoof — MUST be ignored
        }
        res_create = client.post(
            "/api/v1/therapist/patients",
            json=payload,
            headers=sana_headers,
        )
        assert res_create.status_code == 201, f"Expected 201, got {res_create.status_code}: {res_create.text}"
        created = res_create.json()
        created_patient_id = created["patient_id"]
        assert created["full_name"] == "QA Test Patient"
        assert created["email"] == test_email.lower()
        assert created["age"] == 32
        assert created["gender"] == "Male"
        assert created["condition"] == "Rotator Cuff Tendinopathy"
        assert created["phone_number"] == "+92-300-5550199"
        assert created["medical_notes"] == "Synthetic test patient for registration verification."
        assert created["emergency_contact"] == "Test Contact +92-300-5550100"
        assert created["rehabilitation_goals"] == "Pain-free overhead elevation to 120 degrees."
        assert "password_hash" not in created and "password" not in created
        assert created["assignments_count"] == 0, "Must NOT auto-assign exercises on registration"
        print("✓ Test 1 Passed: Therapist registered new patient (201 Created, zero auto-assignments, no secret leak)")

        # 5. Automatically associated with authenticated therapist (spoof ignored)
        assert created["therapist_id"] == "therapist-sana-01", (
            f"Expected ownership therapist-sana-01, got {created['therapist_id']}"
        )
        print("✓ Test 5 Passed: Patient ownership strictly bound to authenticated therapist (spoof ignored)")

        # 6. Password stored as bcrypt hash in SQLite
        db_patient = db.query(PatientModel).filter_by(patient_id=created_patient_id).first()
        assert db_patient is not None
        assert db_patient.password_hash != test_password
        assert db_patient.password_hash.startswith(("$2b$", "$2a$", "$2y$")), (
            "Password hash must be bcrypt format"
        )
        print("✓ Test 6 Passed: Patient password stored securely as bcrypt hash")

        # 2. Newly registered patient can authenticate via existing patient login API
        pat_login = login_token(test_email, test_password)
        assert pat_login["role"] == "patient"
        assert pat_login["patient"]["patient_id"] == created_patient_id
        assert pat_login["patient"]["therapist_id"] == "therapist-sana-01"
        pat_headers = {"Authorization": f"Bearer {pat_login['access_token']}"}
        print("✓ Test 2 Passed: Newly registered patient authenticated via mobile auth API with role='patient'")

        # 3. Patient appears in therapist's patient list and overview
        res_list = client.get("/api/v1/therapist/patients", headers=sana_headers)
        assert res_list.status_code == 200
        sana_patient_ids = [p["patient_id"] for p in res_list.json()]
        assert created_patient_id in sana_patient_ids
        assert "patient-ayesha-01" in sana_patient_ids

        res_ov = client.get("/api/v1/therapist/overview", headers=sana_headers)
        assert res_ov.status_code == 200
        assert res_ov.json()["active_patients_count"] >= 2
        print("✓ Test 3 Passed: Patient appears in therapist directory and overview KPI")

        # 4. Duplicate email rejected (409 Conflict — exact, uppercase, and therapist email)
        res_dup = client.post(
            "/api/v1/therapist/patients",
            json={**payload, "email": test_email.upper()},
            headers=sana_headers,
        )
        assert res_dup.status_code == 409, f"Expected 409 Conflict, got {res_dup.status_code}"

        res_dup_therapist = client.post(
            "/api/v1/therapist/patients",
            json={**payload, "email": "sana.khan@rehabiq.pk"},
            headers=sana_headers,
        )
        assert res_dup_therapist.status_code == 409
        print("✓ Test 4 Passed: Duplicate emails (case-insensitive & therapist collision) rejected with HTTP 409")

        # 7. Patient cannot access therapist endpoints (403 Forbidden)
        res_pat_reg = client.post(
            "/api/v1/therapist/patients",
            json={**payload, "email": f"blocked.{uuid.uuid4().hex[:6]}@rehabiq.test"},
            headers=pat_headers,
        )
        assert res_pat_reg.status_code == 403
        res_pat_list = client.get("/api/v1/therapist/patients", headers=pat_headers)
        assert res_pat_list.status_code == 403
        print("✓ Test 7 Passed: Newly registered patient blocked from therapist endpoints (403)")

        # 8. Another therapist (Dr. Tariq) cannot access new patient's records
        res_tariq_list = client.get("/api/v1/therapist/patients", headers=tariq_headers)
        assert res_tariq_list.status_code == 200
        assert created_patient_id not in [p["patient_id"] for p in res_tariq_list.json()]

        res_tariq_detail = client.get(
            f"/api/v1/therapist/patients/{created_patient_id}", headers=tariq_headers
        )
        assert res_tariq_detail.status_code == 403

        res_tariq_assigns = client.get(
            f"/api/v1/therapist/patients/{created_patient_id}/assignments", headers=tariq_headers
        )
        assert res_tariq_assigns.status_code == 403
        print("✓ Test 8 Passed: Cross-therapist access strictly blocked (403) and excluded from directory")

        # 10. Newly registered patient can receive exercise assignments via existing API
        res_assign = client.post(
            f"/api/v1/therapist/patients/{created_patient_id}/assignments",
            json={"exercise_id": 1, "target_range": 90.0, "prescribed_sets": 3, "prescribed_reps": 10},
            headers=sana_headers,
        )
        assert res_assign.status_code == 201, f"Expected 201, got {res_assign.status_code}: {res_assign.text}"
        assign_data = res_assign.json()
        assert assign_data["exercise_id"] == 1
        assert assign_data["status"] == "unlocked"

        # Duplicate assignment rejected (409)
        res_dup_assign = client.post(
            f"/api/v1/therapist/patients/{created_patient_id}/assignments",
            json={"exercise_id": 1, "target_range": 90.0, "prescribed_sets": 3, "prescribed_reps": 10},
            headers=sana_headers,
        )
        assert res_dup_assign.status_code == 409

        # Patient mobile app sees the newly assigned exercise
        res_me_assigns = client.get("/api/v1/patients/me/assignments", headers=pat_headers)
        assert res_me_assigns.status_code == 200
        me_assigns = res_me_assigns.json()
        assert len(me_assigns) == 1
        assert me_assigns[0]["exercise_id"] == 1
        assert me_assigns[0]["status"] == "unlocked"
        print("✓ Test 10 Passed: Newly registered patient received assignment and mobile endpoint reflects it")

        # 9. Verify Ayesha Malik records remain completely unchanged
        ayesha_after = db.query(PatientModel).filter_by(patient_id="patient-ayesha-01").first()
        assert ayesha_after is not None
        assert ayesha_after.full_name == "Ayesha Malik"
        assert ayesha_after.therapist_id == "therapist-sana-01"
        ayesha_assigns_after = (
            db.query(ExerciseAssignmentModel)
            .filter_by(patient_id="patient-ayesha-01")
            .count()
        )
        assert ayesha_assigns_after == ayesha_assigns_before
        assert db.query(SessionModel).count() == baseline_sessions
        assert db.query(RepetitionMetricModel).count() == baseline_metrics
        print("✓ Test 9 Passed: Ayesha Malik records, assignments, and historical sessions remain untouched")

        print("\nALL 10 THERAPIST-LED PATIENT REGISTRATION TESTS PASSED SUCCESSFULLY!")

    finally:
        # Clean up synthetic unit-test patient so DB remains clean
        if created_patient_id:
            db.query(ExerciseAssignmentModel).filter_by(patient_id=created_patient_id).delete()
            db.query(PatientModel).filter_by(patient_id=created_patient_id).delete()
            db.commit()
        db.close()


if __name__ == "__main__":
    run_patient_registration_tests()

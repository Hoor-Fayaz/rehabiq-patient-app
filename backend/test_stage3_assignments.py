"""
Stage 3 Verification Suite: Exercise Assignments & Lock/Unlock Access Control
Verifies real-time sync between therapist dashboard actions and patient mobile app APIs,
including session rejection on locked exercises and ownership boundaries.
"""

from fastapi.testclient import TestClient

from backend.app.main import (
    app,
    Base,
    engine,
    SessionLocal,
    seed_initial_database,
    TherapistModel,
    PatientModel,
    ExerciseAssignmentModel,
    SessionModel,
)
from backend.app.security import hash_password

Base.metadata.create_all(bind=engine)
with SessionLocal() as db:
    seed_initial_database(db)

    # Ensure second therapist and second patient for ownership boundary tests
    other_ther = db.query(TherapistModel).filter_by(therapist_id="therapist-other-02").first()
    if not other_ther:
        other_ther = TherapistModel(
            therapist_id="therapist-other-02",
            full_name="Dr. Tariq Mehmood",
            organization="KPK Orthopedic Center",
            login_email="tariq.mehmood@rehabiq.pk",
            password_hash=hash_password("TherapistPass2026!"),
        )
        db.add(other_ther)
        db.commit()

    other_pat = db.query(PatientModel).filter_by(patient_id="patient-bob-02").first()
    if not other_pat:
        other_pat = PatientModel(
            patient_id="patient-bob-02",
            therapist_id=other_ther.therapist_id,
            full_name="Bob Jenkins",
            full_name_ur="باب جینکنز",
            email="bob.jenkins@rehabiq.pk",
            password_hash=hash_password("PatientPass2026!"),
            preferred_language="en",
        )
        db.add(other_pat)
        db.commit()

client = TestClient(app)


def test_stage3_exercise_assignments_and_locking():
    print("\n--- Running Stage 3 Exercise Assignments & Lock/Unlock Tests ---")

    # 1. Log in Dr. Sana Khan (Therapist)
    sana_res = client.post(
        "/api/v1/auth/login",
        json={"email": "sana.khan@rehabiq.pk", "password": "Therapist2026!"},
    )
    assert sana_res.status_code == 200
    sana_token = sana_res.json()["access_token"]
    sana_headers = {"Authorization": f"Bearer {sana_token}"}

    # 2. Log in Dr. Tariq Mehmood (Other Therapist)
    tariq_res = client.post(
        "/api/v1/auth/login",
        json={"email": "tariq.mehmood@rehabiq.pk", "password": "TherapistPass2026!"},
    )
    assert tariq_res.status_code == 200
    tariq_token = tariq_res.json()["access_token"]
    tariq_headers = {"Authorization": f"Bearer {tariq_token}"}

    # 3. Log in Ayesha Malik (Patient)
    ayesha_res = client.post(
        "/api/v1/auth/login",
        json={"email": "ayesha.malik@rehabiq.pk", "password": "RehabIQ2026!"},
    )
    assert ayesha_res.status_code == 200
    ayesha_token = ayesha_res.json()["access_token"]
    ayesha_headers = {"Authorization": f"Bearer {ayesha_token}"}

    # Test 1: Therapist retrieves own patient's assignments
    resp = client.get("/api/v1/therapist/patients/patient-ayesha-01/assignments", headers=sana_headers)
    assert resp.status_code == 200
    assignments = resp.json()
    assert len(assignments) == 12
    print(f"✓ Test 1 Passed: Dr. Sana retrieved Ayesha's {len(assignments)} assignments")

    # Test 2: Cross-therapist ownership protection
    resp = client.get("/api/v1/therapist/patients/patient-bob-02/assignments", headers=sana_headers)
    assert resp.status_code == 403, f"Expected 403, got {resp.status_code}"
    assert "belongs to another clinician" in resp.json()["detail"]
    print("✓ Test 2 Passed: Dr. Sana blocked from viewing Dr. Tariq's patient assignments (403)")

    # Test 3: Patient token cannot call therapist assignment endpoint
    resp = client.get("/api/v1/therapist/patients/patient-ayesha-01/assignments", headers=ayesha_headers)
    assert resp.status_code == 403
    assert "therapist role required" in resp.json()["detail"]
    print("✓ Test 3 Passed: Patient token rejected from therapist assignment routes (403)")

    # Test 4: Prevent duplicate assignment for same exercise
    resp = client.post(
        "/api/v1/therapist/patients/patient-ayesha-01/assignments",
        headers=sana_headers,
        json={"exercise_id": 1, "target_range": 90.0, "prescribed_sets": 3, "prescribed_reps": 12},
    )
    assert resp.status_code == 409, f"Expected 409 Conflict, got {resp.status_code}"
    assert "already assigned" in resp.json()["detail"]
    print("✓ Test 4 Passed: Duplicate assignment attempt rejected with 409 Conflict")

    # Test 5: Reject invalid exercise ID outside 1-12
    resp = client.post(
        "/api/v1/therapist/patients/patient-ayesha-01/assignments",
        headers=sana_headers,
        json={"exercise_id": 99, "target_range": 90.0, "prescribed_sets": 3, "prescribed_reps": 12},
    )
    assert resp.status_code in (400, 422), f"Expected 400 or 422, got {resp.status_code}"
    print("✓ Test 5 Passed: Invalid exercise ID outside approved shortlist rejected")

    # Test 6: Therapist can assign new exercise (for Bob who has none)
    # Ensure idempotent clean state for Bob
    db.query(ExerciseAssignmentModel).filter_by(patient_id="patient-bob-02").delete()
    db.commit()

    resp = client.post(
        "/api/v1/therapist/patients/patient-bob-02/assignments",
        headers=tariq_headers,
        json={"exercise_id": 7, "target_range": 90.0, "prescribed_sets": 3, "prescribed_reps": 10},
    )
    assert resp.status_code == 201
    bob_assign = resp.json()
    assert bob_assign["exercise_id"] == 7
    assert bob_assign["status"] == "unlocked"
    print("✓ Test 6 Passed: Dr. Tariq successfully assigned approved Squat (#7) to Bob")

    # Test 7: Therapist updates prescription values
    assign_6 = next(a for a in assignments if a["exercise_id"] == 6)
    assign_id = assign_6["assignment_id"]
    resp = client.put(
        f"/api/v1/therapist/assignments/{assign_id}",
        headers=sana_headers,
        json={"target_range": 50.0, "prescribed_sets": 4, "prescribed_reps": 15},
    )
    assert resp.status_code == 200
    updated = resp.json()
    assert updated["target_range"] == 50.0
    assert updated["prescribed_sets"] == 4
    assert updated["prescribed_reps"] == 15
    print("✓ Test 7 Passed: Therapist updated prescription volume and target range")

    # Test 8: LOCKING - Therapist locks Exercise #6 (Leg Abduction)
    # Ensure it starts as unlocked
    if assign_6["status"] != "unlocked":
        client.post(f"/api/v1/therapist/assignments/{assign_id}/toggle-lock", headers=sana_headers)

    # Now toggle to lock
    resp = client.post(f"/api/v1/therapist/assignments/{assign_id}/toggle-lock", headers=sana_headers)
    assert resp.status_code == 200
    assert resp.json()["status"] == "locked"
    print("✓ Test 8 Passed: Therapist locked assignment #6 via toggle endpoint")

    # Test 9: PATIENT API SYNC - Patient assignments endpoint returns 'locked'
    p_assign_resp = client.get("/api/v1/patients/me/assignments", headers=ayesha_headers)
    assert p_assign_resp.status_code == 200
    p_assigns = p_assign_resp.json()
    p_assign_6 = next(a for a in p_assigns if a["exercise_id"] == 6)
    assert p_assign_6["status"] == "locked", "Sync failure: Patient endpoint did not see locked status!"
    print("✓ Test 9 Passed: Patient app assignments endpoint synchronously reflects 'locked' status")

    # Test 10: BACKEND ENFORCEMENT - Patient CANNOT record a session for locked exercise (403)
    record_resp = client.post(
        "/api/v1/sessions",
        headers=ayesha_headers,
        json={
            "assignment_id": assign_id,
            "exercise_id": 6,
            "started_at": "2026-11-24T20:50:00Z",
            "completed_at": "2026-11-24T20:58:00Z",
            "rep_count": 10,
            "sets_completed": 2,
            "mean_form_score": 85.0,
            "post_session_pain": 2,
            "repetition_metrics": [],
            "detected_violations": [],
        },
    )
    assert record_resp.status_code == 403, f"Expected 403, got {record_resp.status_code}"
    assert "locked or unassigned" in record_resp.json()["detail"]
    print("✓ Test 10 Passed: Backend session recording strictly rejected locked exercise with HTTP 403")

    # Test 11: UNLOCKING - Therapist unlocks Exercise #6
    resp = client.post(f"/api/v1/therapist/assignments/{assign_id}/toggle-lock", headers=sana_headers)
    assert resp.status_code == 200
    assert resp.json()["status"] == "unlocked"
    print("✓ Test 11 Passed: Therapist unlocked assignment #6")

    # Test 12: PATIENT API SYNC - Patient app sees 'unlocked'
    p_assign_resp = client.get("/api/v1/patients/me/assignments", headers=ayesha_headers)
    assert p_assign_resp.status_code == 200
    p_assign_6_new = next(a for a in p_assign_resp.json() if a["exercise_id"] == 6)
    assert p_assign_6_new["status"] == "unlocked"
    print("✓ Test 12 Passed: Patient app assignments endpoint synchronously reflects 'unlocked' status")

    # Test 13: Patient can record valid session when unlocked
    valid_record_resp = client.post(
        "/api/v1/sessions",
        headers=ayesha_headers,
        json={
            "assignment_id": assign_id,
            "exercise_id": 6,
            "started_at": "2026-11-24T23:59:50Z",
            "completed_at": "2026-11-24T23:59:58Z",
            "rep_count": 12,
            "sets_completed": 1,
            "mean_form_score": 90.0,
            "post_session_pain": 1,
            "repetition_metrics": [],
            "detected_violations": [],
        },
    )
    assert valid_record_resp.status_code == 200
    temp_stage3_sess_id = valid_record_resp.json()["session_id"]
    print("✓ Test 13 Passed: Patient successfully recorded session after exercise was unlocked")

    # Test 14: Cross-therapist lock tampering blocked
    cross_lock_resp = client.post(f"/api/v1/therapist/assignments/{assign_id}/toggle-lock", headers=tariq_headers)
    assert cross_lock_resp.status_code == 403
    assert "belongs to another clinician" in cross_lock_resp.json()["detail"]
    print("✓ Test 14 Passed: Dr. Tariq blocked from modifying Dr. Sana's patient assignment (403)")

    # Idempotent cleanup: delete only the session created in this test run
    db.query(SessionModel).filter_by(session_id=temp_stage3_sess_id).delete()
    db.query(ExerciseAssignmentModel).filter_by(patient_id="patient-bob-02").delete()
    db.commit()

    print("\nALL STAGE 3 EXERCISE ASSIGNMENT & LOCKING TESTS PASSED SUCCESSFULLY!")


if __name__ == "__main__":
    test_stage3_exercise_assignments_and_locking()

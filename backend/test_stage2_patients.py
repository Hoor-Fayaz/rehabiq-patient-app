"""
Stage 2 Verification Suite: Therapist Dashboard Overview & Patient Management
Verifies live database KPI calculation, patient filtering/search, and strict
query-level therapist ownership isolation (preventing cross-therapist data leakage).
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
)
from backend.app.security import hash_password

# Initialize and seed database
Base.metadata.create_all(bind=engine)
with SessionLocal() as db:
    seed_initial_database(db)

    # Ensure a second therapist and second patient exist for cross-ownership testing
    other_therapist = db.query(TherapistModel).filter_by(therapist_id="therapist-other-02").first()
    if not other_therapist:
        other_therapist = TherapistModel(
            therapist_id="therapist-other-02",
            full_name="Dr. Tariq Mehmood",
            organization="KPK Orthopedic Center",
            login_email="tariq.mehmood@rehabiq.pk",
            password_hash=hash_password("TherapistPass2026!"),
        )
        db.add(other_therapist)
        db.commit()

    other_patient = db.query(PatientModel).filter_by(patient_id="patient-bob-02").first()
    if not other_patient:
        other_patient = PatientModel(
            patient_id="patient-bob-02",
            therapist_id=other_therapist.therapist_id,
            full_name="Bob Jenkins",
            full_name_ur="باب جینکنز",
            email="bob.jenkins@rehabiq.pk",
            password_hash=hash_password("PatientPass2026!"),
            preferred_language="en",
        )
        db.add(other_patient)
        db.commit()

client = TestClient(app)


def test_stage2_therapist_overview_and_patient_management():
    print("\n--- Running Stage 2 Therapist Overview & Patient Management Tests ---")

    # 1. Log in as Dr. Sana Khan
    sana_login = client.post(
        "/api/v1/auth/login",
        json={"email": "sana.khan@rehabiq.pk", "password": "Therapist2026!"},
    )
    assert sana_login.status_code == 200
    sana_token = sana_login.json()["access_token"]
    sana_headers = {"Authorization": f"Bearer {sana_token}"}

    # 2. Log in as Dr. Tariq Mehmood (Second Therapist)
    tariq_login = client.post(
        "/api/v1/auth/login",
        json={"email": "tariq.mehmood@rehabiq.pk", "password": "TherapistPass2026!"},
    )
    assert tariq_login.status_code == 200
    tariq_token = tariq_login.json()["access_token"]
    tariq_headers = {"Authorization": f"Bearer {tariq_token}"}

    # 3. Log in as patient (Ayesha)
    ayesha_login = client.post(
        "/api/v1/auth/login",
        json={"email": "ayesha.malik@rehabiq.pk", "password": "RehabIQ2026!"},
    )
    assert ayesha_login.status_code == 200
    patient_token = ayesha_login.json()["access_token"]
    patient_headers = {"Authorization": f"Bearer {patient_token}"}

    # 4. Role Enforcement: Patient cannot access therapist overview
    p_denied = client.get("/api/v1/therapist/overview", headers=patient_headers)
    assert p_denied.status_code == 403, f"Expected 403, got {p_denied.status_code}"
    print("✓ Test 1 Passed: Patient token rejected from therapist overview (403)")

    # 5. Role Enforcement: Patient cannot access therapist patients list
    p_denied_list = client.get("/api/v1/therapist/patients", headers=patient_headers)
    assert p_denied_list.status_code == 403
    print("✓ Test 2 Passed: Patient token rejected from therapist patients list (403)")

    # 6. Dr. Sana retrieves live overview KPIs
    overview_resp = client.get("/api/v1/therapist/overview", headers=sana_headers)
    assert overview_resp.status_code == 200
    overview_data = overview_resp.json()
    assert overview_data["active_patients_count"] >= 1
    assert "adherence_rate_pct" in overview_data
    assert "needs_attention_count" in overview_data
    print(f"✓ Test 3 Passed: Dr. Sana overview KPI retrieved (Active patients: {overview_data['active_patients_count']})")

    # 7. Dr. Sana retrieves her patient list
    patients_resp = client.get("/api/v1/therapist/patients", headers=sana_headers)
    assert patients_resp.status_code == 200
    sana_patients = patients_resp.json()
    sana_patient_ids = [p["patient_id"] for p in sana_patients]
    assert "patient-ayesha-01" in sana_patient_ids
    assert "patient-bob-02" not in sana_patient_ids, "Security breach: Dr. Sana saw Dr. Tariq's patient!"
    print("✓ Test 4 Passed: Dr. Sana patient list returns only assigned patients")

    # 8. Dr. Tariq retrieves his patient list
    tariq_patients_resp = client.get("/api/v1/therapist/patients", headers=tariq_headers)
    assert tariq_patients_resp.status_code == 200
    tariq_patients = tariq_patients_resp.json()
    tariq_patient_ids = [p["patient_id"] for p in tariq_patients]
    assert "patient-bob-02" in tariq_patient_ids
    assert "patient-ayesha-01" not in tariq_patient_ids, "Security breach: Dr. Tariq saw Dr. Sana's patient!"
    print("✓ Test 5 Passed: Dr. Tariq patient list returns only assigned patients")

    # 9. Cross-Therapist Access Control: Dr. Sana attempts to view Bob Jenkins profile -> 403 Forbidden
    cross_access_resp = client.get("/api/v1/therapist/patients/patient-bob-02", headers=sana_headers)
    assert cross_access_resp.status_code == 403, f"Expected 403 Forbidden, got {cross_access_resp.status_code}"
    assert "assigned to another clinician" in cross_access_resp.json()["detail"]
    print("✓ Test 6 Passed: Cross-therapist patient profile access strictly blocked with 403")

    # 10. Non-existent patient ID returns 404 Not Found
    not_found_resp = client.get("/api/v1/therapist/patients/patient-unknown-999", headers=sana_headers)
    assert not_found_resp.status_code == 404
    assert "Patient record not found" in not_found_resp.json()["detail"]
    print("✓ Test 7 Passed: Non-existent patient ID returns 404")

    # 11. Dr. Sana views Ayesha Malik detailed profile
    ayesha_detail_resp = client.get("/api/v1/therapist/patients/patient-ayesha-01", headers=sana_headers)
    assert ayesha_detail_resp.status_code == 200
    ayesha_detail = ayesha_detail_resp.json()
    assert ayesha_detail["full_name"] == "Ayesha Malik"
    assert ayesha_detail["patient_id"] == "patient-ayesha-01"
    assert ayesha_detail["assignments_count"] == 12
    assert ayesha_detail["unlocked_assignments_count"] == 3
    assert isinstance(ayesha_detail["score_trend"], list)
    print("✓ Test 8 Passed: Patient detail contains real database counts and assignment totals")

    # 12. Search filter functionality
    search_match = client.get("/api/v1/therapist/patients?search=ayesha", headers=sana_headers)
    assert search_match.status_code == 200
    assert len(search_match.json()) == 1
    assert search_match.json()[0]["full_name"] == "Ayesha Malik"

    search_nomatch = client.get("/api/v1/therapist/patients?search=nonexistentname", headers=sana_headers)
    assert search_nomatch.status_code == 200
    assert len(search_nomatch.json()) == 0
    print("✓ Test 9 Passed: Search filtering by name operates accurately on database records")

    print("\nALL STAGE 2 OVERVIEW & PATIENT MANAGEMENT TESTS PASSED SUCCESSFULLY!")


if __name__ == "__main__":
    test_stage2_therapist_overview_and_patient_management()

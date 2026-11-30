"""
Stage 1 Authentication & Authorization Verification Suite for RehabIQ.
Tests dual login (patient & therapist), bcrypt verification, JWT role separation,
and prevention of cross-role privilege escalation.
"""

from datetime import datetime, timedelta
import jwt
from fastapi.testclient import TestClient

from backend.app.main import (
    app,
    Base,
    engine,
    SessionLocal,
    seed_initial_database,
    JWT_SECRET,
    JWT_ALGORITHM,
    TherapistModel,
    PatientModel,
)
from backend.app.security import hash_password, verify_password

# Initialize and seed database
Base.metadata.create_all(bind=engine)
with SessionLocal() as db:
    seed_initial_database(db)

client = TestClient(app)


def test_stage1_authentication_and_authorization():
    print("\n--- Running Stage 1 Auth & Security Tests ---")

    # 1. Unknown user login rejected
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": "nonexistent@rehabiq.pk", "password": "AnyPassword123!"},
    )
    assert resp.status_code == 401, f"Expected 401, got {resp.status_code}"
    print("✓ Test 1 Passed: Non-existent email rejected with 401")

    # 2. Patient invalid password rejected
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": "ayesha.malik@rehabiq.pk", "password": "WrongPassword!"},
    )
    assert resp.status_code == 401
    assert "Invalid email or password" in resp.json()["detail"]
    print("✓ Test 2 Passed: Patient invalid password rejected with 401")

    # 3. Patient valid login succeeds
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": "ayesha.malik@rehabiq.pk", "password": "RehabIQ2026!"},
    )
    assert resp.status_code == 200, resp.text
    p_data = resp.json()
    assert p_data["role"] == "patient"
    assert p_data["patient"] is not None
    assert p_data["patient"]["full_name"] == "Ayesha Malik"
    assert p_data["therapist"] is None
    patient_token = p_data["access_token"]
    print("✓ Test 3 Passed: Patient login succeeds with valid role and profile")

    # 4. Therapist invalid password rejected
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": "sana.khan@rehabiq.pk", "password": "WrongPassword!"},
    )
    assert resp.status_code == 401
    assert "Invalid email or password" in resp.json()["detail"]
    print("✓ Test 4 Passed: Therapist invalid password rejected with 401")

    # 5. Therapist valid login succeeds
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": "sana.khan@rehabiq.pk", "password": "Therapist2026!"},
    )
    assert resp.status_code == 200, resp.text
    t_data = resp.json()
    assert t_data["role"] == "therapist"
    assert t_data["therapist"] is not None
    assert t_data["therapist"]["full_name"] == "Dr. Sana Khan"
    assert t_data["patient"] is None
    therapist_token = t_data["access_token"]
    print("✓ Test 5 Passed: Therapist login succeeds with valid role and profile")

    # 6. Password hash upgrade to bcrypt verified
    with SessionLocal() as db:
        pat = db.query(PatientModel).filter_by(email="ayesha.malik@rehabiq.pk").first()
        ther = db.query(TherapistModel).filter_by(login_email="sana.khan@rehabiq.pk").first()
        assert pat.password_hash.startswith(("$2a$", "$2b$", "$2y$")), "Patient password not upgraded to bcrypt"
        assert ther.password_hash.startswith(("$2a$", "$2b$", "$2y$")), "Therapist password not upgraded to bcrypt"
    print("✓ Test 6 Passed: Passwords automatically upgraded to bcrypt hashes")

    # 7. Protected therapist endpoint accessible with therapist token
    resp = client.get(
        "/api/v1/therapist/me",
        headers={"Authorization": f"Bearer {therapist_token}"},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["therapist_id"] == "therapist-sana-01"
    print("✓ Test 7 Passed: Protected therapist endpoint returns therapist profile")

    # 8. Role Separation: Patient cannot access therapist endpoint
    resp = client.get(
        "/api/v1/therapist/me",
        headers={"Authorization": f"Bearer {patient_token}"},
    )
    assert resp.status_code == 403, f"Expected 403, got {resp.status_code}"
    assert "therapist role required" in resp.json()["detail"]
    print("✓ Test 8 Passed: Patient token rejected from therapist endpoint with 403")

    # 9. Role Separation: Therapist cannot access patient endpoint
    resp = client.get(
        "/api/v1/patients/me",
        headers={"Authorization": f"Bearer {therapist_token}"},
    )
    assert resp.status_code == 403, f"Expected 403, got {resp.status_code}"
    assert "patient role required" in resp.json()["detail"]
    print("✓ Test 9 Passed: Therapist token rejected from patient endpoint with 403")

    # 10. Expired token rejected
    expired_payload = {
        "sub": "therapist-sana-01",
        "role": "therapist",
        "exp": datetime.utcnow() - timedelta(minutes=10),
    }
    expired_token = jwt.encode(expired_payload, JWT_SECRET, algorithm=JWT_ALGORITHM)
    resp = client.get(
        "/api/v1/therapist/me",
        headers={"Authorization": f"Bearer {expired_token}"},
    )
    assert resp.status_code == 401
    assert "Invalid or expired JWT token" in resp.json()["detail"]
    print("✓ Test 10 Passed: Expired token rejected with 401")

    # 11. Tampered token rejected
    tampered_token = therapist_token[:-4] + "abcd"
    resp = client.get(
        "/api/v1/therapist/me",
        headers={"Authorization": f"Bearer {tampered_token}"},
    )
    assert resp.status_code == 401
    assert "Invalid or expired JWT token" in resp.json()["detail"]
    print("✓ Test 11 Passed: Tampered token rejected with 401")

    print("\nALL STAGE 1 AUTHENTICATION & SECURITY TESTS PASSED SUCCESSFULLY!")


if __name__ == "__main__":
    test_stage1_authentication_and_authorization()

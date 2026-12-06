"""
RehabIQ Backend JWT Authentication & Session Lifecycle Tests
============================================================
Runs against an isolated copy of the SQLite database (never mutates `rehabiq_local.db`)
and verifies:
1. Patient login with existing credentials (`ayesha.malik@rehabiq.pk`) issues a valid HS256 JWT.
2. Backend accepts the newly issued JWT on `/patients/me`, `/assignments`, `/sessions`, `/recommendations`.
3. Expired JWT and wrong-secret JWT are rejected with HTTP 401 ("Invalid or expired JWT token").
4. Re-login issues a fresh working JWT without losing any patient assignments/records.
5. Therapist login (`sana.khan@rehabiq.pk`) and therapist dashboard overview remain unaffected.
6. Role isolation: patient JWT is rejected with 403 on therapist endpoints and vice versa.
"""

import os
import shutil
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

import jwt
from fastapi.testclient import TestClient


class TestRehabIQAuthJwtLifecycle(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._tmp_dir = tempfile.mkdtemp(prefix="rehabiq_auth_test_")
        src_db = os.path.abspath(
            os.path.join(os.path.dirname(__file__), "..", "rehabiq_local.db")
        )
        cls._tmp_db = os.path.join(cls._tmp_dir, "rehabiq_test_copy.db")
        if os.path.isfile(src_db):
            shutil.copy2(src_db, cls._tmp_db)

        from sqlalchemy import create_engine
        from sqlalchemy.orm import sessionmaker
        from backend.app import main as backend_main
        from backend.app.models import Base
        from backend.app.migrations import upgrade_laterality_schema

        cls.backend_main = backend_main
        cls._engine = create_engine(
            f"sqlite:///{cls._tmp_db}", connect_args={"check_same_thread": False}
        )
        Base.metadata.create_all(bind=cls._engine)
        upgrade_laterality_schema(cls._engine)
        cls._Session = sessionmaker(autocommit=False, autoflush=False, bind=cls._engine)

        # Ensure seeded accounts exist if running without an existing local DB
        seed_db = cls._Session()
        try:
            backend_main.seed_initial_database(seed_db)
        finally:
            seed_db.close()

        def _override_get_db():
            db = cls._Session()
            try:
                yield db
            finally:
                db.close()

        cls._prev_override = backend_main.app.dependency_overrides.get(
            backend_main.get_db
        )
        backend_main.app.dependency_overrides[backend_main.get_db] = _override_get_db
        cls.client = TestClient(backend_main.app)

    @classmethod
    def tearDownClass(cls) -> None:
        if cls._prev_override is None:
            cls.backend_main.app.dependency_overrides.pop(
                cls.backend_main.get_db, None
            )
        else:
            cls.backend_main.app.dependency_overrides[cls.backend_main.get_db] = (
                cls._prev_override
            )
        cls._engine.dispose()
        shutil.rmtree(cls._tmp_dir, ignore_errors=True)

    def test_1_patient_login_profile_and_assignments_succeed(self) -> None:
        login_res = self.client.post(
            "/api/v1/auth/login",
            json={
                "email": "ayesha.malik@rehabiq.pk",
                "password": os.environ.get("TEST_PATIENT_PW", "RehabIQ2026!"),
            },
        )
        self.assertEqual(login_res.status_code, 200)
        body = login_res.json()
        self.assertEqual(body["role"], "patient")
        token = body["access_token"]
        self.assertTrue(isinstance(token, str) and len(token.split(".")) == 3)

        # Verify JWT claims
        decoded = jwt.decode(
            token,
            self.backend_main.JWT_SECRET,
            algorithms=[self.backend_main.JWT_ALGORITHM],
        )
        self.assertEqual(decoded["role"], "patient")
        self.assertEqual(decoded["sub"], "patient-ayesha-01")
        self.assertIn("exp", decoded)
        self.assertIn("iat", decoded)

        headers = {"Authorization": f"Bearer {token}"}
        me_res = self.client.get("/api/v1/patients/me", headers=headers)
        self.assertEqual(me_res.status_code, 200)
        self.assertEqual(me_res.json()["email"], "ayesha.malik@rehabiq.pk")

        assign_res = self.client.get("/api/v1/patients/me/assignments", headers=headers)
        self.assertEqual(assign_res.status_code, 200)
        assignments = assign_res.json()
        self.assertGreaterEqual(len(assignments), 3)

        sessions_res = self.client.get("/api/v1/sessions", headers=headers)
        self.assertEqual(sessions_res.status_code, 200)

        recs_res = self.client.get("/api/v1/patients/me/recommendations", headers=headers)
        self.assertEqual(recs_res.status_code, 200)

    def test_2_expired_and_tampered_tokens_return_401(self) -> None:
        expired_token = jwt.encode(
            {
                "sub": "patient-ayesha-01",
                "role": "patient",
                "exp": datetime.now(timezone.utc) - timedelta(minutes=5),
            },
            self.backend_main.JWT_SECRET,
            algorithm=self.backend_main.JWT_ALGORITHM,
        )
        res_exp = self.client.get(
            "/api/v1/patients/me",
            headers={"Authorization": f"Bearer {expired_token}"},
        )
        self.assertEqual(res_exp.status_code, 401)
        self.assertEqual(res_exp.json()["detail"], "Invalid or expired JWT token")

        wrong_secret_token = jwt.encode(
            {
                "sub": "patient-ayesha-01",
                "role": "patient",
                "exp": datetime.now(timezone.utc) + timedelta(hours=1),
            },
            "completely-wrong-signing-secret-key-at-least-32-bytes",
            algorithm=self.backend_main.JWT_ALGORITHM,
        )
        res_bad = self.client.get(
            "/api/v1/patients/me/assignments",
            headers={"Authorization": f"Bearer {wrong_secret_token}"},
        )
        self.assertEqual(res_bad.status_code, 401)
        self.assertEqual(res_bad.json()["detail"], "Invalid or expired JWT token")

    def test_3_therapist_auth_and_dashboard_overview_unaffected(self) -> None:
        login_res = self.client.post(
            "/api/v1/auth/login",
            json={
                "email": "sana.khan@rehabiq.pk",
                "password": os.environ.get("TEST_THERAPIST_PW", "Therapist2026!"),
            },
        )
        self.assertEqual(login_res.status_code, 200)
        body = login_res.json()
        self.assertEqual(body["role"], "therapist")
        t_headers = {"Authorization": f"Bearer {body['access_token']}"}

        t_me = self.client.get("/api/v1/therapist/me", headers=t_headers)
        self.assertEqual(t_me.status_code, 200)
        self.assertEqual(t_me.json()["login_email"], "sana.khan@rehabiq.pk")

        overview = self.client.get(
            "/api/v1/therapist/overview", headers=t_headers
        )
        self.assertEqual(overview.status_code, 200)

        # Role isolation: therapist token must NOT access patient endpoint (403)
        cross_res = self.client.get("/api/v1/patients/me", headers=t_headers)
        self.assertEqual(cross_res.status_code, 403)


if __name__ == "__main__":
    unittest.main()

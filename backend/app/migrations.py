"""
Safe, idempotent, reversible database migration for RehabIQ MobiPhysio guidance schema.

Revision: 20261201_mobiphysio_guidance
Adds:
  - session.assessment_report (JSON, nullable)
  - session.therapist_feedback (TEXT, nullable)
  - exercise_protocol table
  - protocol_audit_log table

Guarantees:
  - Never deletes or recreates existing patient, therapist, assignment, or session records.
  - Safe to run on both fresh databases and pre-existing SQLite / PostgreSQL databases.
  - Reversible via downgrade_mobiphysio_schema(engine).
"""

from datetime import datetime
from typing import Dict, Any
from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine

from .models import (
    Base,
    ExerciseProtocolModel,
    ProtocolAuditLogModel,
)

REVISION_ID = "20261201_mobiphysio_guidance"
LATERALITY_REVISION_ID = "20261205_exercise_laterality"
TARGET_ANGLE_REVISION_ID = "20261205_assignment_target_angle"


def _ensure_migrations_table(engine: Engine) -> None:
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                CREATE TABLE IF NOT EXISTS schema_migrations (
                    revision_id VARCHAR(128) PRIMARY KEY,
                    applied_at VARCHAR(64) NOT NULL
                )
                """
            )
        )


def upgrade_mobiphysio_schema(engine: Engine) -> Dict[str, Any]:
    """
    Applies the MobiPhysio guidance schema additions safely and idempotently
    without deleting or altering existing patient/session records.
    """
    _ensure_migrations_table(engine)
    inspector = inspect(engine)
    actions = []

    # 1. Add nullable columns to existing `session` table if missing
    if inspector.has_table("session"):
        existing_cols = {c["name"] for c in inspector.get_columns("session")}
        with engine.begin() as conn:
            if "assessment_report" not in existing_cols:
                conn.execute(text("ALTER TABLE session ADD COLUMN assessment_report JSON"))
                actions.append("added_column:session.assessment_report")
            if "therapist_feedback" not in existing_cols:
                conn.execute(text("ALTER TABLE session ADD COLUMN therapist_feedback TEXT"))
                actions.append("added_column:session.therapist_feedback")

    # 2. Create new protocol tables if missing (leaves all existing tables untouched)
    inspector = inspect(engine)
    if not inspector.has_table(ExerciseProtocolModel.__tablename__):
        ExerciseProtocolModel.__table__.create(bind=engine, checkfirst=True)
        actions.append("created_table:exercise_protocol")
    if not inspector.has_table(ProtocolAuditLogModel.__tablename__):
        ProtocolAuditLogModel.__table__.create(bind=engine, checkfirst=True)
        actions.append("created_table:protocol_audit_log")

    # 3. Record migration revision idempotently
    now_iso = datetime.utcnow().isoformat() + "Z"
    with engine.begin() as conn:
        exists = conn.execute(
            text("SELECT 1 FROM schema_migrations WHERE revision_id = :rev"),
            {"rev": REVISION_ID},
        ).fetchone()
        if not exists:
            conn.execute(
                text(
                    "INSERT INTO schema_migrations (revision_id, applied_at) "
                    "VALUES (:rev, :ts)"
                ),
                {"rev": REVISION_ID, "ts": now_iso},
            )
            actions.append(f"recorded_revision:{REVISION_ID}")

    return {
        "revision_id": REVISION_ID,
        "direction": "upgrade",
        "actions": actions,
    }


def downgrade_mobiphysio_schema(engine: Engine) -> Dict[str, Any]:
    """
    Reverses the MobiPhysio guidance schema additions while preserving all
    original patient, therapist, assignment, and session rows.
    """
    _ensure_migrations_table(engine)
    inspector = inspect(engine)
    actions = []

    # 1. Drop audit log first (FK -> exercise_protocol), then exercise_protocol
    if inspector.has_table(ProtocolAuditLogModel.__tablename__):
        ProtocolAuditLogModel.__table__.drop(bind=engine, checkfirst=True)
        actions.append("dropped_table:protocol_audit_log")
    if inspector.has_table(ExerciseProtocolModel.__tablename__):
        ExerciseProtocolModel.__table__.drop(bind=engine, checkfirst=True)
        actions.append("dropped_table:exercise_protocol")

    # 2. Drop added columns from `session` table if present
    inspector = inspect(engine)
    if inspector.has_table("session"):
        existing_cols = {c["name"] for c in inspector.get_columns("session")}
        with engine.begin() as conn:
            if "therapist_feedback" in existing_cols:
                conn.execute(text("ALTER TABLE session DROP COLUMN therapist_feedback"))
                actions.append("dropped_column:session.therapist_feedback")
            if "assessment_report" in existing_cols:
                conn.execute(text("ALTER TABLE session DROP COLUMN assessment_report"))
                actions.append("dropped_column:session.assessment_report")

    # 3. Remove migration revision marker
    with engine.begin() as conn:
        conn.execute(
            text("DELETE FROM schema_migrations WHERE revision_id = :rev"),
            {"rev": REVISION_ID},
        )
        actions.append(f"removed_revision:{REVISION_ID}")

    return {
        "revision_id": REVISION_ID,
        "direction": "downgrade",
        "actions": actions,
    }


def upgrade_laterality_schema(engine: Engine) -> Dict[str, Any]:
    """Add nullable laterality columns without rewriting any existing records."""
    _ensure_migrations_table(engine)
    actions = []
    additions = {
        "exercise_assignment": {"laterality": "VARCHAR(16)"},
        "session": {
            "prescribed_laterality": "VARCHAR(16)",
            "working_side": "VARCHAR(16)",
        },
        "repetition_metric": {"working_side": "VARCHAR(16)"},
    }
    inspector = inspect(engine)
    with engine.begin() as conn:
        for table, columns in additions.items():
            if not inspector.has_table(table):
                continue
            present = {column["name"] for column in inspector.get_columns(table)}
            for column, sql_type in columns.items():
                if column not in present:
                    conn.execute(
                        text(f"ALTER TABLE {table} ADD COLUMN {column} {sql_type}")
                    )
                    actions.append(f"added_column:{table}.{column}")

    with engine.begin() as conn:
        exists = conn.execute(
            text("SELECT 1 FROM schema_migrations WHERE revision_id = :rev"),
            {"rev": LATERALITY_REVISION_ID},
        ).fetchone()
        if not exists:
            conn.execute(
                text("INSERT INTO schema_migrations (revision_id, applied_at) VALUES (:rev, :ts)"),
                {"rev": LATERALITY_REVISION_ID, "ts": datetime.utcnow().isoformat() + "Z"},
            )
            actions.append(f"recorded_revision:{LATERALITY_REVISION_ID}")
    return {
        "revision_id": LATERALITY_REVISION_ID,
        "direction": "upgrade",
        "actions": actions,
    }


def upgrade_target_angle_schema(engine: Engine) -> Dict[str, Any]:
    """
    Safely and idempotently adds nullable custom target-angle columns to
    `exercise_assignment` without rewriting or deleting any existing records.
    """
    _ensure_migrations_table(engine)
    actions = []
    additions = {
        "exercise_assignment": {
            "custom_target_angle": "FLOAT",
            "target_angle_updated_at": "VARCHAR(64)",
        },
    }
    inspector = inspect(engine)
    with engine.begin() as conn:
        for table, columns in additions.items():
            if not inspector.has_table(table):
                continue
            present = {column["name"] for column in inspector.get_columns(table)}
            for column, sql_type in columns.items():
                if column not in present:
                    conn.execute(
                        text(f"ALTER TABLE {table} ADD COLUMN {column} {sql_type}")
                    )
                    actions.append(f"added_column:{table}.{column}")

    with engine.begin() as conn:
        exists = conn.execute(
            text("SELECT 1 FROM schema_migrations WHERE revision_id = :rev"),
            {"rev": TARGET_ANGLE_REVISION_ID},
        ).fetchone()
        if not exists:
            conn.execute(
                text("INSERT INTO schema_migrations (revision_id, applied_at) VALUES (:rev, :ts)"),
                {"rev": TARGET_ANGLE_REVISION_ID, "ts": datetime.utcnow().isoformat() + "Z"},
            )
            actions.append(f"recorded_revision:{TARGET_ANGLE_REVISION_ID}")
    return {
        "revision_id": TARGET_ANGLE_REVISION_ID,
        "direction": "upgrade",
        "actions": actions,
    }


if __name__ == "__main__":
    import sys
    from .main import engine as app_engine

    cmd = sys.argv[1] if len(sys.argv) > 1 else "upgrade"
    if cmd == "upgrade":
        Base.metadata.create_all(bind=app_engine)
        print(upgrade_mobiphysio_schema(app_engine))
        print(upgrade_laterality_schema(app_engine))
        print(upgrade_target_angle_schema(app_engine))
    elif cmd == "downgrade":
        print(downgrade_mobiphysio_schema(app_engine))
    else:
        raise SystemExit(f"Unknown migration command '{cmd}'. Use 'upgrade' or 'downgrade'.")

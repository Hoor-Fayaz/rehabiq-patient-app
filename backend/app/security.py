"""
Security and password hashing utilities for RehabIQ.
Uses industry-standard bcrypt with salt generation and constant-time verification.
Provides automatic transparent upgrade for legacy seeded accounts.
"""

import bcrypt


def hash_password(plain_password: str) -> str:
    """Hash a plaintext password using bcrypt with random salt."""
    salt = bcrypt.gensalt(rounds=12)
    hashed = bcrypt.hashpw(plain_password.encode("utf-8"), salt)
    return hashed.decode("utf-8")


def verify_password(plain_password: str, stored_hash: str) -> bool:
    """
    Verify a plaintext password against a stored password hash.
    Supports bcrypt ($2a$, $2b$, $2y$) hashes.
    Includes backward-compatible fallback for legacy unhashed seeded accounts.
    """
    if not stored_hash or not plain_password:
        return False

    # Check for standard bcrypt prefix
    if stored_hash.startswith(("$2a$", "$2b$", "$2y$")):
        try:
            return bcrypt.checkpw(
                plain_password.encode("utf-8"),
                stored_hash.encode("utf-8"),
            )
        except Exception:
            return False

    # Legacy plain text comparison for unmigrated initial development seeds
    return plain_password == stored_hash


def needs_rehash(stored_hash: str) -> bool:
    """Check if the stored password should be upgraded to bcrypt."""
    return not stored_hash.startswith(("$2a$", "$2b$", "$2y$"))

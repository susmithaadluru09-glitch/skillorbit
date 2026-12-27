"""Accounts, sign-in sessions and permission checks.

Faculty can read and change every student. A student can only read their own record.
The rules are enforced here on the server, so hiding a button is never the only protection.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import re
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from app.db import get_connection

SESSION_COOKIE = "skillorbit_session"
SESSION_HOURS = 12
MAX_FAILURES = 5
FAILURE_WINDOW_MINUTES = 5
MIN_PASSWORD = 8

# Shared by the synthetic demo accounts only. ".test" addresses can never belong to a real person.
DEMO_PASSWORD = "orbit-demo-2026"
DEMO_FACULTY_EMAIL = "faculty@skillorbit.test"
STUDENT_EMAIL_DOMAIN = "student.skillorbit.test"

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _stamp(moment: datetime) -> str:
    return moment.isoformat(timespec="seconds")


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"scrypt${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    _, salt, digest = stored.split("$")
    attempt = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1)
    return hmac.compare_digest(attempt.hex(), digest)


# Checked when an email is unknown, so a wrong email takes as long to refuse as a wrong password.
_DECOY_HASH = hash_password(secrets.token_hex(8))


def clean_email(value: str) -> str:
    email = value.strip().lower()
    if len(email) > 254 or not EMAIL_PATTERN.match(email):
        raise HTTPException(status_code=422, detail="Enter a full email address, like name@college.edu.")
    return email


def check_password_rules(password: str) -> None:
    if len(password) < MIN_PASSWORD:
        raise HTTPException(status_code=422, detail=f"Passwords need at least {MIN_PASSWORD} characters.")


def demo_logins_enabled() -> bool:
    return os.getenv("SKILLORBIT_DEMO_LOGINS", "1") != "0"


def ensure_accounts(conn: sqlite3.Connection) -> None:
    """Give every student without an account a login, plus one demo faculty account."""
    missing = conn.execute(
        "SELECT s.id, s.name FROM students s LEFT JOIN users u ON u.student_id = s.id WHERE u.id IS NULL ORDER BY s.id"
    ).fetchall()
    has_faculty = conn.execute("SELECT 1 FROM users WHERE role = 'faculty' LIMIT 1").fetchone()
    if not missing and has_faculty:
        return
    # One hash is reused for these demo accounts: hashing 300 separately would slow the first start by a minute.
    # With demo logins off, the password is random and faculty must set one for each student.
    shared = hash_password(DEMO_PASSWORD if demo_logins_enabled() else secrets.token_urlsafe(24))
    created = _stamp(_now())
    taken = {r[0] for r in conn.execute("SELECT email FROM users")}
    rows = []
    for student in missing:
        slug = re.sub(r"[^a-z0-9]+", ".", student["name"].lower()).strip(".") or "student"
        email = f"{slug}@{STUDENT_EMAIL_DOMAIN}"
        if email in taken:
            email = f"{slug}.{student['id'].lower()}@{STUDENT_EMAIL_DOMAIN}"
        taken.add(email)
        rows.append((email, shared, "student", student["name"], student["id"], created))
    if not has_faculty:
        rows.append((DEMO_FACULTY_EMAIL, shared, "faculty", "Demo Faculty", None, created))
    with conn:
        conn.executemany(
            "INSERT INTO users (email, password_hash, role, name, student_id, created_at) VALUES (?, ?, ?, ?, ?, ?)", rows
        )


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def public_user(row: sqlite3.Row | dict[str, Any]) -> dict[str, Any]:
    return {k: row[k] for k in ("id", "email", "role", "name", "student_id")}


def optional_user(request: Request) -> dict[str, Any] | None:
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None
    with get_connection() as conn:
        row = conn.execute(
            "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
            (_token_hash(token), _stamp(_now())),
        ).fetchone()
    return public_user(row) if row else None


def signed_in(user: dict[str, Any] | None = Depends(optional_user)) -> dict[str, Any]:
    if user is None:
        raise HTTPException(status_code=401, detail="Sign in to continue.")
    return user


def faculty_only(user: dict[str, Any] = Depends(signed_in)) -> dict[str, Any]:
    if user["role"] != "faculty":
        raise HTTPException(status_code=403, detail="Only faculty can do this. Your record is read-only.")
    return user


def can_view_student(student_id: str, user: dict[str, Any] = Depends(signed_in)) -> dict[str, Any]:
    if user["role"] != "faculty" and user["student_id"] != student_id:
        raise HTTPException(status_code=403, detail="You can only open your own record.")
    return user



def own_practice(student_id: str, user: dict[str, Any] = Depends(can_view_student)) -> dict[str, Any]:
    """Only the student can answer, or the model would learn about whoever typed instead."""
    if user["role"] != "student":
        raise HTTPException(status_code=403, detail="Only the student can answer their practice questions.")
    return user

class LoginRequest(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)
    role: str = Field(pattern="^(student|faculty)$")


router = APIRouter(prefix="/api/auth")


@router.post("/login")
def login(body: LoginRequest, response: Response) -> dict[str, Any]:
    email = clean_email(body.email)
    now = _now()
    with get_connection() as conn:
        failures = conn.execute(
            """
            SELECT COUNT(*) FROM login_events
            WHERE email = ? AND success = 0 AND at > ?
              AND id > COALESCE((SELECT MAX(id) FROM login_events WHERE email = ? AND success = 1), 0)
            """,
            (email, _stamp(now - timedelta(minutes=FAILURE_WINDOW_MINUTES)), email),
        ).fetchone()[0]
        if failures >= MAX_FAILURES:
            raise HTTPException(
                status_code=429, detail=f"Too many wrong passwords. Wait {FAILURE_WINDOW_MINUTES} minutes, then try again."
            )

        user = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        correct = verify_password(body.password, user["password_hash"] if user else _DECOY_HASH) and user is not None
        if not correct:
            # Only someone who knows the password they signed up with learns where the request stands.
            request = conn.execute(
                "SELECT password_hash, status FROM signup_requests WHERE email = ? AND status != 'approved'", (email,)
            ).fetchone()
            if request and verify_password(body.password, request["password_hash"]):
                raise HTTPException(
                    status_code=403,
                    detail="Your account is waiting for faculty to approve it. Try again once they have."
                    if request["status"] == "pending"
                    else "Faculty turned this request down. Check your details with them, then create the account again.",
                )
        with conn:
            conn.execute(
                "INSERT INTO login_events (email, user_id, success, at) VALUES (?, ?, ?, ?)",
                (email, user["id"] if user else None, int(correct), _stamp(now)),
            )
        if not correct:
            raise HTTPException(status_code=401, detail="That email and password don't match.")
        if user["role"] != body.role:
            raise HTTPException(
                status_code=403, detail=f"This is a {user['role']} account. Choose {user['role'].capitalize()} above, then sign in."
            )

        token = secrets.token_urlsafe(32)
        with conn:
            conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (_stamp(now),))
            conn.execute(
                "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
                (_token_hash(token), user["id"], _stamp(now), _stamp(now + timedelta(hours=SESSION_HOURS))),
            )
            conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (_stamp(now), user["id"]))
    # HttpOnly keeps scripts from reading it; Strict keeps other sites from using it.
    # Render serves over HTTPS and always sets RENDER; on this computer the site is plain HTTP.
    response.set_cookie(
        SESSION_COOKIE, token, max_age=SESSION_HOURS * 3600, httponly=True, samesite="strict", path="/", secure=bool(os.getenv("RENDER"))
    )
    return {"user": public_user(user)}


@router.post("/logout")
def logout(request: Request, response: Response) -> dict[str, str]:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        with get_connection() as conn, conn:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_token_hash(token),))
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"status": "signed out"}


@router.get("/me")
def me(user: dict[str, Any] | None = Depends(optional_user)) -> dict[str, Any]:
    return {"user": user}


@router.get("/demo")
def demo_logins() -> dict[str, Any]:
    """Synthetic logins the sign-in page can fill in. Set SKILLORBIT_DEMO_LOGINS=0 to turn this off."""
    if not demo_logins_enabled():
        return {"student": None, "faculty": None}
    with get_connection() as conn:
        row = conn.execute("SELECT email FROM users WHERE student_id = 'STU-0001'").fetchone()
    student = {"email": row["email"], "password": DEMO_PASSWORD} if row else None
    return {"student": student, "faculty": {"email": DEMO_FACULTY_EMAIL, "password": DEMO_PASSWORD}}

"""People asking for an account, and faculty deciding.

Nobody gets in on their own word. A roll number opens a student's marks and a faculty account opens
everyone's, so an existing faculty member checks each request before it becomes an account.
"""

from __future__ import annotations

import re
import sqlite3
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field

from app.auth import check_password_rules, clean_email, hash_password
from app.records import log_change

# Anyone can reach the form, so the waiting list has a ceiling.
MAX_WAITING = 500
ROLL_PATTERN = re.compile(r"[A-Z0-9][A-Z0-9 ._-]{0,39}")


class SignupInput(BaseModel):
    role: Literal["student", "faculty"]
    name: str = Field(max_length=100)
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)
    # The student's program, or the department a faculty member teaches in.
    program: str = Field(max_length=100)
    student_id: str = Field(default="", max_length=40)
    semester: int = Field(default=1, ge=1, le=12)
    target_role: str = ""


class SignupDecision(BaseModel):
    approve: bool


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def find_student_id(conn: sqlite3.Connection, roll: str) -> str | None:
    """The stored spelling of a roll number, so cs-01 and CS-01 are the same student."""
    row = conn.execute("SELECT id FROM students WHERE id = ? COLLATE NOCASE ORDER BY id = ? DESC", (roll, roll)).fetchone()
    return row["id"] if row else None


def _account_in_use(conn: sqlite3.Connection, student_id: str) -> sqlite3.Row | None:
    """The student's account, if a person has already made it theirs."""
    return conn.execute(
        """
        SELECT * FROM users WHERE student_id = ? AND (
            last_login_at IS NOT NULL
            OR student_id IN (SELECT student_id FROM signup_requests WHERE status = 'approved' AND role = 'student'))
        """,
        (student_id,),
    ).fetchone()


def _check_email(conn: sqlite3.Connection, email: str, student_id: str | None) -> None:
    """An email is free, or belongs to the untouched login that an upload made for this same student."""
    owner = conn.execute("SELECT student_id FROM users WHERE email = ?", (email,)).fetchone()
    if owner and (student_id is None or owner["student_id"] != student_id or _account_in_use(conn, student_id)):
        raise HTTPException(
            status_code=409, detail="That email already has an account. Sign in, or ask faculty to set a new password."
        )


def request_account(conn: sqlite3.Connection, body: SignupInput) -> None:
    name, program = " ".join(body.name.split()), " ".join(body.program.split())
    if not name:
        raise HTTPException(status_code=422, detail="Enter your full name.")
    email = clean_email(body.email)
    check_password_rules(body.password)
    if not program:
        raise HTTPException(status_code=422, detail="Enter your program." if body.role == "student" else "Enter your department.")

    student_id = semester = target_role = None
    if body.role == "student":
        roll = " ".join(body.student_id.upper().split())
        if not ROLL_PATTERN.fullmatch(roll):
            raise HTTPException(status_code=422, detail="Enter your roll number using letters, numbers, dots or dashes.")
        if not conn.execute("SELECT 1 FROM roles WHERE id = ?", (body.target_role,)).fetchone():
            raise HTTPException(status_code=422, detail="Choose the career you're aiming for.")
        student_id = find_student_id(conn, roll) or roll
        semester, target_role = body.semester, body.target_role
    _check_email(conn, email, student_id)
    if conn.execute("SELECT 1 FROM signup_requests WHERE email = ? AND status = 'pending'", (email,)).fetchone():
        raise HTTPException(status_code=409, detail="A request with that email is already waiting for faculty.")
    if conn.execute("SELECT COUNT(*) FROM signup_requests WHERE status = 'pending'").fetchone()[0] >= MAX_WAITING:
        raise HTTPException(status_code=429, detail="Too many requests are waiting. Ask faculty to clear some, then try again.")

    with conn:
        # An earlier request that was turned down makes way for the new one.
        conn.execute(
            """
            INSERT OR REPLACE INTO signup_requests
                (role, email, password_hash, name, program, student_id, semester, target_role, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
            """,
            (body.role, email, hash_password(body.password), name, program, student_id, semester, target_role, _now()),
        )


def list_requests(conn: sqlite3.Connection) -> dict[str, Any]:
    waiting = []
    for r in conn.execute("SELECT * FROM signup_requests WHERE status = 'pending' ORDER BY id").fetchall():
        item = {k: r[k] for k in ("id", "role", "email", "name", "program", "student_id", "semester", "created_at")}
        record_id = find_student_id(conn, r["student_id"]) if r["student_id"] else None
        record = conn.execute("SELECT name FROM students WHERE id = ?", (record_id,)).fetchone() if record_id else None
        in_use = _account_in_use(conn, record_id) if record_id else None
        item["record_name"] = record["name"] if record else None
        item["in_use_by"] = in_use["email"] if in_use else None
        waiting.append(item)
    return {"requests": waiting}


def decide(conn: sqlite3.Connection, user: dict[str, Any], request_id: int, approve: bool) -> None:
    request = conn.execute("SELECT * FROM signup_requests WHERE id = ? AND status = 'pending'", (request_id,)).fetchone()
    if request is None:
        raise HTTPException(status_code=404, detail="That request has already been handled.")
    who = f"{request['role']} sign-up from {request['name']} ({request['email']})"
    if not approve:
        with conn:
            conn.execute("UPDATE signup_requests SET status = 'declined' WHERE id = ?", (request_id,))
            log_change(conn, user, None, f"Declined {who}")
        return

    is_student = request["role"] == "student"
    record_id = find_student_id(conn, request["student_id"]) if is_student else None
    student_id = record_id or request["student_id"]
    if record_id and (owner := _account_in_use(conn, record_id)):
        raise HTTPException(
            status_code=409,
            detail=f"{record_id} already has an account in use ({owner['email']}). Set a new password in that student's record instead.",
        )
    _check_email(conn, request["email"], student_id)
    with conn:
        if is_student and record_id is None:
            conn.execute(
                "INSERT INTO students (id, name, program, semester, target_role) VALUES (?, ?, ?, ?, ?)",
                (student_id, request["name"], request["program"], request["semester"], request["target_role"]),
            )
        account = conn.execute("SELECT id FROM users WHERE student_id = ?", (student_id,)).fetchone() if is_student else None
        if account:
            conn.execute(
                "UPDATE users SET email = ?, password_hash = ? WHERE id = ?",
                (request["email"], request["password_hash"], account["id"]),
            )
        else:
            conn.execute(
                "INSERT INTO users (email, password_hash, role, name, student_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (request["email"], request["password_hash"], request["role"], request["name"], student_id, _now()),
            )
        # The password now lives with the account only.
        conn.execute(
            "UPDATE signup_requests SET status = 'approved', password_hash = '', student_id = ? WHERE id = ?", (student_id, request_id)
        )
        log_change(conn, user, student_id, f"Approved {who}")

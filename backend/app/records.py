"""Faculty edits to student data. Every change is saved together with who made it and when."""

from __future__ import annotations

import secrets
import sqlite3
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field, field_validator

from app.auth import check_password_rules, clean_email, hash_password
from app.dates import parse_record_date

RecordKind = Literal["assessment", "project", "course"]

# kind -> (table, value column); courses have no value
TABLES: dict[str, tuple[str, str | None]] = {
    "assessment": ("assessments", "score"),
    "project": ("projects", "rating"),
    "course": ("courses_completed", None),
}


def _checked_date(value: str | None) -> str | None:
    return parse_record_date(value).isoformat() if value is not None else None


class RecordInput(BaseModel):
    kind: RecordKind
    skill_id: str
    value: float | None = Field(default=None, ge=0.0, le=100.0)
    date: str

    _date = field_validator("date")(_checked_date)


class RecordUpdate(BaseModel):
    value: float | None = Field(default=None, ge=0.0, le=100.0)
    date: str | None = None

    _date = field_validator("date")(_checked_date)


class StudentUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    program: str | None = Field(default=None, min_length=1, max_length=100)
    semester: int | None = Field(default=None, ge=1, le=12)
    target_role: str | None = None
    email: str | None = None
    password: str | None = Field(default=None, max_length=200)

    @field_validator("name", "program")
    @classmethod
    def _not_blank(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("can't be blank.")
        return value.strip() if value is not None else None


class AccountInput(BaseModel):
    role: Literal["student", "faculty"]
    name: str = Field(min_length=1, max_length=100)
    email: str
    password: str = Field(max_length=200)
    program: str = Field(default="", max_length=100)
    semester: int = Field(default=1, ge=1, le=12)
    target_role: str = ""


def log_change(conn: sqlite3.Connection, user: dict[str, Any], student_id: str | None, summary: str) -> None:
    conn.execute(
        "INSERT INTO change_log (at, user_id, user_name, student_id, summary) VALUES (?, ?, ?, ?, ?)",
        (datetime.now(timezone.utc).isoformat(timespec="seconds"), user["id"], user["name"], student_id, summary),
    )


def require_student(conn: sqlite3.Connection, student_id: str) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM students WHERE id = ?", (student_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Student not found.")
    return row


def skill_name(conn: sqlite3.Connection, skill_id: str) -> str:
    row = conn.execute("SELECT name FROM skills WHERE id = ?", (skill_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Skill not found.")
    return row["name"]


def _require_role(conn: sqlite3.Connection, role_id: str) -> str:
    row = conn.execute("SELECT name FROM roles WHERE id = ?", (role_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=400, detail="Choose one of the listed career roles.")
    return row["name"]


def _require_free_email(conn: sqlite3.Connection, email: str, except_student: str | None = None) -> str:
    cleaned = clean_email(email)
    row = conn.execute("SELECT student_id FROM users WHERE email = ?", (cleaned,)).fetchone()
    if row and (except_student is None or row["student_id"] != except_student):
        raise HTTPException(status_code=409, detail="Another account already uses that email.")
    return cleaned


def _describe(kind: str, value: float | None, date: str) -> str:
    return f"{date}" if kind == "course" else f"{value:g} on {date}"


def list_records(conn: sqlite3.Connection, student_id: str) -> dict[str, Any]:
    require_student(conn, student_id)
    records: list[dict[str, Any]] = []
    for kind, (table, column) in TABLES.items():
        for r in conn.execute(
            f"SELECT t.id, t.skill_id, k.name AS skill_name, {column or 'NULL'} AS value, t.date "
            f"FROM {table} t JOIN skills k ON k.id = t.skill_id WHERE t.student_id = ?",
            (student_id,),
        ):
            records.append({"kind": kind, **dict(r)})
    records.sort(key=lambda r: (r["date"], r["id"]), reverse=True)
    account = conn.execute("SELECT email, last_login_at FROM users WHERE student_id = ?", (student_id,)).fetchone()
    changes = conn.execute(
        "SELECT id, at, user_name, summary FROM change_log WHERE student_id = ? ORDER BY id DESC LIMIT 50", (student_id,)
    ).fetchall()
    return {
        "student_id": student_id,
        "email": account["email"] if account else None,
        "last_login_at": account["last_login_at"] if account else None,
        "records": records,
        "changes": [dict(c) for c in changes],
    }


def add_record(conn: sqlite3.Connection, user: dict[str, Any], student_id: str, body: RecordInput) -> None:
    require_student(conn, student_id)
    name = skill_name(conn, body.skill_id)
    table, column = TABLES[body.kind]
    if column and body.value is None:
        raise HTTPException(status_code=422, detail="Enter a score.")
    with conn:
        if column:
            conn.execute(
                f"INSERT INTO {table} (student_id, skill_id, {column}, date) VALUES (?, ?, ?, ?)",
                (student_id, body.skill_id, body.value, body.date),
            )
        else:
            conn.execute(
                f"INSERT INTO {table} (student_id, skill_id, date) VALUES (?, ?, ?)", (student_id, body.skill_id, body.date)
            )
        log_change(conn, user, student_id, f"Added {name} {body.kind}: {_describe(body.kind, body.value, body.date)}")


def _find_record(conn: sqlite3.Connection, student_id: str, kind: str, record_id: int) -> sqlite3.Row:
    table, column = TABLES[kind]
    row = conn.execute(
        f"SELECT t.id, {column or 'NULL'} AS value, t.date, k.name AS skill_name FROM {table} t "
        "JOIN skills k ON k.id = t.skill_id WHERE t.id = ? AND t.student_id = ?",
        (record_id, student_id),
    ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="That record no longer exists.")
    return row


def update_record(
    conn: sqlite3.Connection, user: dict[str, Any], student_id: str, kind: str, record_id: int, body: RecordUpdate
) -> None:
    old = _find_record(conn, student_id, kind, record_id)
    table, column = TABLES[kind]
    value = body.value if column and body.value is not None else old["value"]
    date = body.date or old["date"]
    if (value, date) == (old["value"], old["date"]):
        return
    with conn:
        if column:
            conn.execute(f"UPDATE {table} SET {column} = ?, date = ? WHERE id = ?", (value, date, record_id))
        else:
            conn.execute(f"UPDATE {table} SET date = ? WHERE id = ?", (date, record_id))
        before, after = _describe(kind, old["value"], old["date"]), _describe(kind, value, date)
        log_change(conn, user, student_id, f"Changed {old['skill_name']} {kind}: {before} to {after}")


def delete_record(conn: sqlite3.Connection, user: dict[str, Any], student_id: str, kind: str, record_id: int) -> None:
    old = _find_record(conn, student_id, kind, record_id)
    with conn:
        conn.execute(f"DELETE FROM {TABLES[kind][0]} WHERE id = ?", (record_id,))
        log_change(
            conn, user, student_id, f"Deleted {old['skill_name']} {kind}: {_describe(kind, old['value'], old['date'])}"
        )


def update_student(conn: sqlite3.Connection, user: dict[str, Any], student_id: str, body: StudentUpdate) -> None:
    old = require_student(conn, student_id)
    account = conn.execute("SELECT * FROM users WHERE student_id = ?", (student_id,)).fetchone()
    changes: list[str] = []
    fields = {k: getattr(body, k) for k in ("name", "program", "semester", "target_role")}
    fields = {k: v for k, v in fields.items() if v is not None and v != old[k]}
    if "target_role" in fields:
        _require_role(conn, fields["target_role"])
    for key, value in fields.items():
        if key == "target_role":
            changes.append(f"target role from {_require_role(conn, old[key])} to {_require_role(conn, value)}")
        else:
            changes.append(f"{key} from {old[key]} to {value}")
    email = _require_free_email(conn, body.email, student_id) if body.email is not None else None
    if body.password:
        check_password_rules(body.password)

    with conn:
        for key, value in fields.items():
            conn.execute(f"UPDATE students SET {key} = ? WHERE id = ?", (value, student_id))
        if "name" in fields:
            conn.execute("UPDATE users SET name = ? WHERE student_id = ?", (fields["name"], student_id))
        if account and email and email != account["email"]:
            conn.execute("UPDATE users SET email = ? WHERE id = ?", (email, account["id"]))
            changes.append(f"email from {account['email']} to {email}")
        if account and body.password:
            conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (hash_password(body.password), account["id"]))
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (account["id"],))
            changes.append("password")
        if changes:
            log_change(conn, user, student_id, "Changed " + "; ".join(changes))


def create_account(conn: sqlite3.Connection, user: dict[str, Any], body: AccountInput) -> dict[str, Any]:
    email = _require_free_email(conn, body.email)
    check_password_rules(body.password)
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Enter a name.")
    student_id = None
    if body.role == "student":
        _require_role(conn, body.target_role)
        if not body.program.strip():
            raise HTTPException(status_code=422, detail="Enter the student's program.")
        while student_id is None or conn.execute("SELECT 1 FROM students WHERE id = ?", (student_id,)).fetchone():
            student_id = f"STU-{secrets.randbelow(80000) + 10000}"
    password = hash_password(body.password)
    with conn:
        if student_id:
            conn.execute(
                "INSERT INTO students (id, name, program, semester, target_role) VALUES (?, ?, ?, ?, ?)",
                (student_id, name, body.program.strip(), body.semester, body.target_role),
            )
        conn.execute(
            "INSERT INTO users (email, password_hash, role, name, student_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (email, password, body.role, name, student_id, datetime.now(timezone.utc).isoformat(timespec="seconds")),
        )
        log_change(conn, user, student_id, f"Created {body.role} account for {name}")
    return {"role": body.role, "name": name, "email": email, "student_id": student_id}

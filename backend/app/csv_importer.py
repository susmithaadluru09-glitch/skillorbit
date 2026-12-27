"""CSV import for faculty: whole students and their marks, checked row by row before anything is saved.

Two layouts are accepted and told apart by their columns:
- marks sheet: one row per student, one column per skill, a mark from 0 to 100 in each cell
- record list: one row per mark, with skill_id, record_type, value and date columns
"""

from __future__ import annotations

import csv
import difflib
import io
import re
import sqlite3
from datetime import date
from typing import Any

from app.auth import EMAIL_PATTERN, ensure_accounts
from app.dates import parse_record_date

STUDENT_COLUMNS = ["student_id", "name", "program", "semester", "target_role"]
RECORD_COLUMNS = ["skill_id", "record_type", "value", "date"]
VALID_RECORD_TYPES = {"assessment", "project", "course"}
MAX_CSV_BYTES = 5 * 1024 * 1024

# What teachers tend to call these columns, once lower-cased with underscores.
ALIASES = {
    "id": "student_id", "roll_no": "student_id", "roll_number": "student_id", "roll": "student_id",
    "student_name": "name", "full_name": "name",
    "programme": "program", "branch": "program", "department": "program",
    "sem": "semester",
    "role": "target_role", "career_role": "target_role", "target_career_role": "target_role",
    "email_address": "email", "login_email": "email",
    "skill": "skill_id", "type": "record_type", "score": "value", "marks": "value",
}


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")


def _refuse(message: str, row: int = 0, column: str = "file") -> dict[str, Any]:
    return {"ok": False, "accepted_rows": 0, "total_rows": 0, "errors": [{"row": row, "column": column, "message": message}]}


def _decode(raw: bytes) -> str | None:
    # Excel saves "CSV" in the Windows encoding unless told otherwise.
    for encoding in ("utf-8-sig", "cp1252"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    return None


def validate_and_import_csv(conn: sqlite3.Connection, raw_bytes: bytes) -> dict[str, Any]:
    """Save every row, or save nothing and explain each mistake."""
    if len(raw_bytes) > MAX_CSV_BYTES:
        return _refuse("CSV files can be up to 5 MB.")
    text = _decode(raw_bytes)
    if text is None or "\x00" in text:
        return _refuse("This isn't a CSV text file. In Excel, use Save As and choose CSV.")
    if not text.strip():
        return _refuse("Uploaded CSV file is empty.")

    first_line = text.lstrip().splitlines()[0]
    delimiter = max(",;\t", key=first_line.count)
    rows = csv.reader(io.StringIO(text), delimiter=delimiter)
    header = next(rows)
    columns = [ALIASES.get(_slug(h), _slug(h)) for h in header]
    skill_names = {r["id"]: r["name"] for r in conn.execute("SELECT id, name FROM skills")}
    role_names = {r["id"]: r["name"] for r in conn.execute("SELECT id, name FROM roles")}
    skill_lookup = {_slug(k): sid for sid, name in skill_names.items() for k in (sid, name)}
    role_lookup = {_slug(k): rid for rid, name in role_names.items() for k in (rid, name)}

    is_list = "skill_id" in columns or "record_type" in columns
    missing = sorted(set(STUDENT_COLUMNS + (RECORD_COLUMNS if is_list else [])) - set(columns))
    if missing:
        return _refuse(f"Missing required columns: {', '.join(missing)}.", 1, "header")
    doubled = sorted({c for c in columns if c and columns.count(c) > 1})
    if doubled:
        return _refuse(f"These columns appear twice: {', '.join(doubled)}.", 1, "header")

    skill_columns: dict[int, str] = {}
    errors: list[dict[str, Any]] = []
    if not is_list:
        for i, (column, original) in enumerate(zip(columns, header)):
            if not column or column in STUDENT_COLUMNS or column in ("email", "date"):
                continue
            if column in skill_lookup:
                skill_columns[i] = skill_lookup[column]
                continue
            close = difflib.get_close_matches(column, skill_lookup, n=1)
            hint = f" Did you mean '{skill_names[skill_lookup[close[0]]]}'?" if close else ""
            errors.append({"row": 1, "column": original.strip(), "message": f"'{original.strip()}' is not a skill SkillOrbit knows.{hint}"})
        if errors:
            return {"ok": False, "accepted_rows": 0, "total_rows": 0, "errors": errors}
        if not skill_columns:
            return _refuse("Add at least one skill column, such as Python Programming.", 1, "header")

    students: dict[str, dict[str, Any]] = {}
    marks: list[tuple[str, str, str, float, str]] = []
    owners = {r["email"]: r["student_id"] or "faculty" for r in conn.execute("SELECT email, student_id FROM users")}
    stored_ids = {r[0].lower(): r[0] for r in conn.execute("SELECT id FROM students")}
    total_rows = 0

    for row_num, cells in enumerate(rows, start=2):
        if not any(c.strip() for c in cells):
            continue
        total_rows += 1
        row = {c: (cells[i].strip() if i < len(cells) else "") for i, c in enumerate(columns) if c}

        def add_err(col: str, msg: str) -> None:
            errors.append({"row": row_num, "column": col, "message": msg})

        sid = stored_ids.get(row["student_id"].lower(), row["student_id"])
        for col in ("student_id", "name", "program"):
            if not row[col]:
                add_err(col, f"{col} cannot be empty.")
        semester = 0
        try:
            semester = int(row["semester"])
            if not 1 <= semester <= 12:
                add_err("semester", f"semester '{row['semester']}' must be between 1 and 12.")
        except ValueError:
            add_err("semester", f"semester '{row['semester']}' is not a valid integer.")
        role = role_lookup.get(_slug(row["target_role"]))
        if role is None:
            add_err("target_role", f"Unknown target_role '{row['target_role']}'. Use one of: {', '.join(role_names.values())}.")

        email = row.get("email", "").lower()
        if email:
            if not EMAIL_PATTERN.match(email):
                add_err("email", f"'{email}' is not a full email address.")
            elif owners.setdefault(email, sid) != sid:
                add_err("email", f"'{email}' already belongs to another account.")

        when = date.today().isoformat()
        if is_list or row.get("date"):
            try:
                when = parse_record_date(row["date"]).isoformat()
            except ValueError as exc:
                add_err("date", str(exc))

        if is_list:
            kind = row["record_type"].lower()
            skill = skill_lookup.get(_slug(row["skill_id"]))
            if skill is None:
                add_err("skill_id", f"Unknown skill_id '{row['skill_id']}'.")
            if kind not in VALID_RECORD_TYPES:
                add_err("record_type", f"record_type '{kind}' must be assessment, project, or course.")
            found = [("value", skill, kind, row["value"])]
        else:
            found = [(header[i].strip(), skill, "assessment", cells[i].strip()) for i, skill in skill_columns.items() if i < len(cells) and cells[i].strip()]

        for col, skill, kind, value in found:
            number = 0.0
            if kind in ("assessment", "project"):
                label = "Assessment score" if kind == "assessment" else "Project rating"
                allowed = "0 and 100" if kind == "assessment" else "1-5 or 0-100"
                try:
                    number = float(value)
                    # Written this way round so that "nan" is refused too.
                    if not 0.0 <= number <= 100.0:
                        add_err(col, f"{label} '{value}' must be between {allowed}.")
                except ValueError:
                    add_err(col, f"{label} '{value}' must be numeric ({allowed.replace(' and ', '-')}).")
            marks.append((sid, skill or "", kind, number, when))

        students[sid] = {"id": sid, "name": row["name"], "program": row["program"], "semester": semester, "target_role": role, "email": email or students.get(sid, {}).get("email", "")}

    if total_rows == 0:
        return _refuse("CSV contains a header but zero data rows.", 1)
    if errors:
        return {"ok": False, "accepted_rows": 0, "total_rows": total_rows, "errors": errors}

    tables = {"assessment": ("assessments", "score"), "project": ("projects", "rating"), "course": ("courses_completed", None)}
    known = {r[0] for r in conn.execute("SELECT id FROM students")}
    added = dict.fromkeys(students, 0)
    skipped = 0
    with conn:
        conn.executemany(
            "INSERT INTO students (id, name, program, semester, target_role) VALUES (:id, :name, :program, :semester, :target_role) "
            "ON CONFLICT(id) DO UPDATE SET name = excluded.name, program = excluded.program, "
            "semester = excluded.semester, target_role = excluded.target_role",
            list(students.values()),
        )
        for sid, skill, kind, number, when in marks:
            table, column = tables[kind]
            same = f" AND {column} = ?" if column else ""
            values = (sid, skill, when, number) if column else (sid, skill, when)
            # Uploading the same file twice must not count every mark twice.
            if conn.execute(f"SELECT 1 FROM {table} WHERE student_id = ? AND skill_id = ? AND date = ?{same} LIMIT 1", values).fetchone():
                skipped += 1
                continue
            extra = f", {column}" if column else ""
            conn.execute(f"INSERT INTO {table} (student_id, skill_id, date{extra}) VALUES ({', '.join('?' * len(values))})", values)
            added[sid] += 1
    ensure_accounts(conn)
    with conn:
        for s in students.values():
            conn.execute("UPDATE users SET name = ? WHERE student_id = ?", (s["name"], s["id"]))
            # A login the student already uses, or signed up with, keeps its email.
            conn.execute(
                "UPDATE users SET email = ? WHERE student_id = ? AND ? != '' AND last_login_at IS NULL "
                "AND student_id NOT IN (SELECT student_id FROM signup_requests WHERE status = 'approved' AND student_id IS NOT NULL)",
                (s["email"], s["id"], s["email"]),
            )
    emails = {r["student_id"]: r["email"] for r in conn.execute("SELECT student_id, email FROM users WHERE student_id IS NOT NULL")}

    return {
        "ok": True,
        "accepted_rows": total_rows,
        "total_rows": total_rows,
        "marks_added": sum(added.values()),
        "marks_skipped": skipped,
        "new_students": len(set(students) - known),
        "students_affected": sorted(students),
        "students": [
            {"id": sid, "name": s["name"], "email": emails[sid], "marks": added[sid], "is_new": sid not in known}
            for sid, s in students.items()
        ],
        "errors": [],
    }


def build_marks_sheet(conn: sqlite3.Connection) -> str:
    """A ready-to-upload example: a synthetic class of ten with a mark in most skills."""
    import random

    rng = random.Random(7)
    skills = conn.execute("SELECT id, name FROM skills ORDER BY rowid").fetchall()
    roles = [r["name"] for r in conn.execute("SELECT name FROM roles ORDER BY rowid")]
    people = ["Ananya Rao", "Vikram Shetty", "Leela Joseph", "Imran Khan", "Tara Bose", "Nikhil Jain", "Sana Qureshi", "Gopal Das", "Ritu Malhotra", "Joel Dsouza"]
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(["Student ID", "Name", "Program", "Semester", "Target Role", "Email", "Date", *(s["name"] for s in skills)])
    for i, name in enumerate(people):
        level = rng.uniform(52, 84)
        cells = ["" if rng.random() < 0.15 else round(max(20, min(99, level + rng.uniform(-16, 14)))) for _ in skills]
        email = f"{_slug(name).replace('_', '.')}@class.skillorbit.test"
        writer.writerow([f"CLASS-{i + 1:02d}", name, "B.Tech Computer Science", rng.randint(3, 8), roles[i % len(roles)], email, "2026-12-20", *cells])
    return out.getvalue()


SAMPLE_GOOD_CSV = """student_id,name,program,semester,target_role,skill_id,record_type,value,date
STU-9001,Anika Deshmukh,B.Tech Data Science & AI,6,ml_engineer,python,assessment,88,2026-12-10
STU-9001,Anika Deshmukh,B.Tech Data Science & AI,6,ml_engineer,scikit_learn,project,4.5,2026-12-14
STU-9001,Anika Deshmukh,B.Tech Data Science & AI,6,ml_engineer,docker,course,1,2026-12-18
STU-9002,Rishabh Kulkarni,B.Tech Computer Science,5,fullstack_dev,react,assessment,79,2026-12-12
STU-9002,Rishabh Kulkarni,B.Tech Computer Science,5,fullstack_dev,typescript,project,4.2,2026-12-16
"""

SAMPLE_BAD_CSV = """student_id,name,program,semester,target_role,skill_id,record_type,value,date
STU-9003,Maya Verma,B.Tech Computer Science,15,ml_engineer,python,assessment,85,2026-12-10
STU-9004,,B.Tech Data Science & AI,6,unknown_role,quantum_magic,assessment,140,12/10/2026
STU-9005,Dev Nair,B.Tech Computer Science,4,backend_eng,sql,quiz,72,2026-12-15
"""

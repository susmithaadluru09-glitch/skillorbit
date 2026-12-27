"""SQLite database initialization and helpers for SkillOrbit."""

from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "skillorbit.db"


def get_db_path() -> Path:
    env_path = os.getenv("SKILLORBIT_DB_PATH")
    return Path(env_path) if env_path else DEFAULT_DB_PATH


def init_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS students (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            program TEXT NOT NULL,
            semester INTEGER NOT NULL,
            target_role TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS skills (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            category TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS skill_prerequisites (
            skill_id TEXT NOT NULL,
            requires_skill_id TEXT NOT NULL,
            PRIMARY KEY (skill_id, requires_skill_id),
            FOREIGN KEY (skill_id) REFERENCES skills(id) ON DELETE CASCADE,
            FOREIGN KEY (requires_skill_id) REFERENCES skills(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS assessments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            student_id TEXT NOT NULL,
            skill_id TEXT NOT NULL,
            score REAL NOT NULL,
            date TEXT NOT NULL,
            FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
            FOREIGN KEY (skill_id) REFERENCES skills(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS projects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            student_id TEXT NOT NULL,
            skill_id TEXT NOT NULL,
            rating REAL NOT NULL,
            date TEXT NOT NULL,
            FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
            FOREIGN KEY (skill_id) REFERENCES skills(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS courses_completed (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            student_id TEXT NOT NULL,
            skill_id TEXT NOT NULL,
            date TEXT NOT NULL,
            resource_id TEXT,
            path_marker INTEGER,
            FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
            FOREIGN KEY (skill_id) REFERENCES skills(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS self_reports (
            student_id TEXT NOT NULL,
            skill_id TEXT NOT NULL,
            level REAL NOT NULL,
            date TEXT NOT NULL,
            PRIMARY KEY (student_id, skill_id),
            FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
            FOREIGN KEY (skill_id) REFERENCES skills(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS roles (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            summary TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS role_skills (
            role_id TEXT NOT NULL,
            skill_id TEXT NOT NULL,
            required_level REAL NOT NULL,
            weight REAL NOT NULL,
            PRIMARY KEY (role_id, skill_id),
            FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
            FOREIGN KEY (skill_id) REFERENCES skills(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS resources (
            id TEXT PRIMARY KEY,
            skill_id TEXT NOT NULL,
            title TEXT NOT NULL,
            url TEXT NOT NULL,
            level TEXT NOT NULL,
            hours REAL NOT NULL,
            FOREIGN KEY (skill_id) REFERENCES skills(id) ON DELETE CASCADE
        );

        -- A student's account goes with the student; faculty accounts have no student_id.
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL CHECK (role IN ('student', 'faculty')),
            name TEXT NOT NULL,
            student_id TEXT UNIQUE,
            created_at TEXT NOT NULL,
            last_login_at TEXT,
            FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            created_at TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        -- Student ids here may not exist yet, so there is no foreign key.
        CREATE TABLE IF NOT EXISTS signup_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            role TEXT NOT NULL CHECK (role IN ('student', 'faculty')),
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            name TEXT NOT NULL,
            program TEXT NOT NULL,
            student_id TEXT,
            semester INTEGER,
            target_role TEXT,
            status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'declined')),
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS login_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL,
            user_id INTEGER,
            success INTEGER NOT NULL,
            at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS change_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            at TEXT NOT NULL,
            user_id INTEGER NOT NULL,
            user_name TEXT NOT NULL,
            student_id TEXT,
            summary TEXT NOT NULL
        );

        -- One row per finished practice question. Practice never changes a student's marks.
        CREATE TABLE IF NOT EXISTS practice (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            student_id TEXT NOT NULL,
            skill_id TEXT NOT NULL,
            question_id TEXT NOT NULL,
            difficulty INTEGER NOT NULL,
            correct INTEGER NOT NULL,
            solved INTEGER NOT NULL,
            attempts INTEGER NOT NULL,
            hints INTEGER NOT NULL,
            seconds REAL NOT NULL,
            benchmark REAL NOT NULL,
            edit_distance REAL,
            at TEXT NOT NULL,
            source TEXT NOT NULL CHECK (source IN ('simulated', 'live')),
            FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
            FOREIGN KEY (skill_id) REFERENCES skills(id) ON DELETE CASCADE
        );

        -- The question a student is working on now.
        CREATE TABLE IF NOT EXISTS practice_open (
            student_id TEXT PRIMARY KEY,
            question_id TEXT NOT NULL,
            opened_at TEXT NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            hints INTEGER NOT NULL DEFAULT 0,
            first_seconds REAL,
            last_code TEXT,
            edit_total REAL NOT NULL DEFAULT 0,
            edit_count INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_practice_student ON practice(student_id, at);
        CREATE INDEX IF NOT EXISTS idx_login_events_email ON login_events(email, id);
        CREATE INDEX IF NOT EXISTS idx_change_log_student ON change_log(student_id, id);
        CREATE INDEX IF NOT EXISTS idx_assessments_student ON assessments(student_id, skill_id, date);
        CREATE INDEX IF NOT EXISTS idx_projects_student ON projects(student_id, skill_id, date);
        CREATE INDEX IF NOT EXISTS idx_courses_student ON courses_completed(student_id, skill_id, date);
        """
    )
    # Databases created before path_marker existed need the column added in place.
    columns = {row[1] for row in conn.execute("PRAGMA table_info(courses_completed)")}
    if "path_marker" not in columns:
        conn.execute("ALTER TABLE courses_completed ADD COLUMN path_marker INTEGER")
    conn.commit()


@contextmanager
def get_connection(db_path: Path | None = None) -> Iterator[sqlite3.Connection]:
    path = db_path or get_db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
    finally:
        conn.close()

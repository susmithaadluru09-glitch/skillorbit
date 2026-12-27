"""The faculty list of every student has to agree with each student's own page."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.auth import DEMO_FACULTY_EMAIL, DEMO_PASSWORD
from app.main import app


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("SKILLORBIT_DB_PATH", str(tmp_path / "all.db"))
    with TestClient(app) as c:
        login = {"email": DEMO_FACULTY_EMAIL, "password": DEMO_PASSWORD, "role": "faculty"}
        assert c.post("/api/auth/login", json=login).status_code == 200
        yield c


def _all(client: TestClient) -> dict[str, dict]:
    return {s["id"]: s for s in client.get("/api/faculty/students").json()["students"]}


def test_lists_everyone_and_agrees_with_their_own_pages(client: TestClient) -> None:
    students = _all(client)
    assert len(students) == 300
    for sid in ("STU-0001", "STU-0004", "STU-0010", "STU-0150", "STU-0300"):
        row, own = students[sid], client.get(f"/api/students/{sid}/dashboard").json()
        measured = [s for s in own["skills"] if s["has_data"]]
        assert row["role_match_pct"] == own["active_role_match"]["match_pct"]
        assert row["assessed_skills"] == len(measured)
        assert row["avg_score"] == pytest.approx(sum(s["proficiency"] for s in measured) / len(measured), abs=0.06)
        assert row["strongest"]["score"] == max(s["proficiency"] for s in measured)
        assert row["skills_met"] == len(own["active_role_match"]["met_skills"])
        assert row["flags"] == [f["rule"] for f in own["support_flags"]]
    overview = client.get("/api/faculty/overview").json()
    assert "roster" not in overview
    assert sum(bool(s["flags"]) for s in students.values()) == overview["flagged_count"]


def test_a_new_mark_and_a_student_without_marks_show_up(client: TestClient) -> None:
    before = _all(client)["STU-0001"]
    client.post("/api/students/STU-0001/assessments", json={"skill_id": "python", "score": 99})
    assert _all(client)["STU-0001"]["role_match_pct"] > before["role_match_pct"]
    body = {"role": "student", "name": "New Person", "email": "new@college.test", "password": "long-enough", "program": "P", "target_role": "ml_engineer"}
    sid = client.post("/api/faculty/accounts", json=body).json()["student_id"]
    row = _all(client)[sid]
    assert row["avg_score"] is None and row["strongest"] is None and row["category_scores"] == {}
    assert row["biggest_gap"]["score"] is None

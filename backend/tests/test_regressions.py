"""One test for each defect found in the December 2026 review, so none of them can return unnoticed."""

from __future__ import annotations

import datetime as dt
import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import app.main as main_module
from app.auth import DEMO_FACULTY_EMAIL, DEMO_PASSWORD
from app.db import get_connection, init_schema
from app.engine import compute_learning_path, compute_student_skill_profile, load_catalog_maps
from app.resume_parser import extract_resume_text, suggest_skills_from_resume


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("SKILLORBIT_DB_PATH", str(tmp_path / "regressions.db"))
    with TestClient(main_module.app) as c:
        login = {"email": DEMO_FACULTY_EMAIL, "password": DEMO_PASSWORD, "role": "faculty"}
        assert c.post("/api/auth/login", json=login).status_code == 200
        yield c


def _complete_first(client: TestClient, sid: str) -> tuple[dict, dict]:
    step = client.get(f"/api/students/{sid}/dashboard").json()["learning_path"][0]
    res = client.post(
        f"/api/students/{sid}/complete", json={"skill_id": step["skill_id"], "resource_id": step["resource_id"]}
    )
    assert res.status_code == 200
    return step, res.json()


def _inactive(client: TestClient) -> int:
    rows = client.get("/api/faculty/overview").json()["students_needing_support"]
    return sum(any(f["rule"] == "Extended inactivity" for f in r["flags"]) for r in rows)


def test_completing_a_step_always_removes_it_without_inventing_a_score(client: TestClient) -> None:
    for i in range(1, 31):
        sid = f"STU-{i:04d}"
        if not client.get(f"/api/students/{sid}/dashboard").json()["learning_path"]:
            continue
        with get_connection() as conn:
            before = conn.execute("SELECT COUNT(*) FROM assessments").fetchone()[0]
        step, after = _complete_first(client, sid)
        assert step["skill_id"] not in {s["skill_id"] for s in after["learning_path"]}
        with get_connection() as conn:
            assert conn.execute("SELECT COUNT(*) FROM assessments").fetchone()[0] == before
        skill = next(s for s in after["skills"] if s["skill_id"] == step["skill_id"])
        waiting = {a["skill_id"] for a in after["awaiting_assessment"]}
        assert (step["skill_id"] in waiting) == (skill["proficiency"] < step["required_level"])


def test_a_low_assessment_after_completion_brings_the_step_back(client: TestClient) -> None:
    step, _ = _complete_first(client, "STU-0002")
    body = client.post(
        "/api/students/STU-0002/assessments", json={"skill_id": step["skill_id"], "score": 20}
    ).json()
    assert step["skill_id"] in {s["skill_id"] for s in body["learning_path"]}


def test_complete_rejects_a_resource_from_another_skill(client: TestClient) -> None:
    res = client.post("/api/students/STU-0001/complete", json={"skill_id": "python", "resource_id": "res_git_1"})
    assert res.status_code == 400


def test_a_few_late_records_do_not_flag_the_whole_class(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    before = _inactive(client)
    _complete_first(client, "STU-0001")
    assert _inactive(client) <= before

    class LaterDate(dt.date):
        @classmethod
        def today(cls) -> dt.date:
            return cls(2027, 3, 2)

    monkeypatch.setattr("app.dates.date", LaterDate)
    for sid in ("STU-0002", "STU-0003", "STU-0004"):
        res = client.post(
            f"/api/students/{sid}/assessments", json={"skill_id": "python", "score": 80, "date": "2027-03-01"}
        )
        assert res.status_code == 200
    assert _inactive(client) <= before


def test_unassessed_skills_are_left_out_of_averages(client: TestClient) -> None:
    overview = client.get("/api/faculty/overview").json()
    with get_connection() as conn:
        catalog = load_catalog_maps(conn)
        scores = []
        for (sid,) in conn.execute("SELECT id FROM students").fetchall():
            entry = compute_student_skill_profile(conn, sid, catalog, dt.date(2026, 12, 20))["threejs"]
            if entry["has_data"]:
                scores.append(entry["proficiency"])
    row = next(h for h in overview["heatmap"] if h["skill_id"] == "threejs")
    assert row["assessed_students"] == len(scores) < 300
    assert row["cohort_avg"] == pytest.approx(sum(scores) / len(scores), abs=0.2)
    assert all(c["avg_proficiency"] > 40 for c in overview["clusters"])

    dash = client.get("/api/students/STU-0001/dashboard").json()
    for cat in dash["category_radar"]:
        known = [s["proficiency"] for s in dash["skills"] if s["category"] == cat["category"] and s["has_data"]]
        assert cat["assessed"] == len(known)
        if known:
            assert cat["proficiency"] == pytest.approx(sum(known) / len(known), abs=0.1)
        else:
            assert cat["proficiency"] is None


@pytest.mark.parametrize(
    "question",
    [
        "Who will win the next election?",
        "What is the weather in Delhi?",
        "Which phone is best to buy?",
        "How do I learn to cook pasta?",
        "Is this machine good?",
        "What is the capital of France?",
        "What are Aditi's scores?",
        "Am I better than Aditi?",
        "Compare me with STU-0002",
        "Who are the other students in my class?",
    ],
)
def test_mentor_refuses_questions_outside_the_record(client: TestClient, question: str) -> None:
    body = client.post("/api/students/STU-0001/mentor", json={"message": question}).json()
    assert body["out_of_scope"] is True, body["reply"]


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        ("What should I learn next?", "learning path"),
        ("What are my biggest gaps?", "gap(s)"),
        ("What are my top strengths?", "strongest"),
        ("How is my progress trending?", "composite score"),
        ("Which career role fits me best?", "active target role"),
        ("Do I have any support flags?", "flag"),
        ("Show my data", "Summary for"),
        ("hi", "Summary for"),
        ("What is my Python score?", "Python Programming"),
        ("What web skills do I have?", "Web & Frontend"),
    ],
)
def test_mentor_answers_questions_about_the_record(client: TestClient, question: str, expected: str) -> None:
    body = client.post("/api/students/STU-0001/mentor", json={"message": question}).json()
    assert body["out_of_scope"] is False
    assert expected in body["reply"]


def test_indirect_prerequisites_come_first_on_every_path(client: TestClient) -> None:
    with get_connection() as conn:
        catalog = load_catalog_maps(conn)
        ancestors = catalog["ancestors_by_skill"]
        assert "sql" in ancestors["system_design"]
        ref = dt.date(2026, 12, 20)
        for (sid,) in conn.execute("SELECT id FROM students").fetchall():
            profile = compute_student_skill_profile(conn, sid, catalog, ref)
            for role in catalog["roles"]:
                seen: set[str] = set()
                order = [s["skill_id"] for s in compute_learning_path(profile, role["id"], catalog)]
                for skill in order:
                    late = (ancestors[skill] & set(order)) - seen
                    assert not late, f"{sid}/{role['id']}: {late} listed after {skill}"
                    seen.add(skill)


@pytest.mark.parametrize("bad", ["garbage", "2026-02-30", "9999-01-01", "1890-01-01", ""])
def test_invalid_assessment_dates_are_rejected_and_break_nothing(client: TestClient, bad: str) -> None:
    res = client.post("/api/students/STU-0001/assessments", json={"skill_id": "python", "score": 80, "date": bad})
    assert res.status_code == 422
    assert client.get("/api/students/STU-0001/dashboard").status_code == 200


def test_csv_dates_without_zero_padding_are_normalised(client: TestClient) -> None:
    csv = (
        "student_id,name,program,semester,target_role,skill_id,record_type,value,date\n"
        "STU-9100,Pad Test,B.Tech CS,3,ml_engineer,python,assessment,70,2026-1-5\n"
    )
    res = client.post("/api/faculty/import-csv", files={"file": ("a.csv", csv.encode(), "text/csv")})
    assert res.status_code == 200
    assert client.get("/api/students/STU-9100/dashboard").status_code == 200
    late = csv.replace("2026-1-5", "2199-01-01")
    res = client.post("/api/faculty/import-csv", files={"file": ("a.csv", late.encode(), "text/csv")})
    assert res.status_code == 422
    assert "future" in res.json()["errors"][0]["message"]


def test_resume_ignores_negated_and_everyday_words(client: TestClient) -> None:
    with get_connection() as conn:
        catalog = load_catalog_maps(conn)

    def found(text: str) -> set[str]:
        return {s["skill_id"] for s in suggest_skills_from_resume(text, catalog, {})}

    assert found("I have never used Python. Hobbies: express trains, sprint running, matrix movies.") == set()
    assert found("No experience with Docker or Kubernetes, but I use React daily.") == {"react"}
    assert found("Not only Python but also Express.js servers.") == {"python", "nodejs"}


def test_resume_without_readable_text_is_explained(client: TestClient) -> None:
    assert extract_resume_text("x.pdf", b"%PDF-1.4\nstream\n\x00\x01\x02\nendstream") == ""
    res = client.post(
        "/api/students/STU-0001/resume-parse", files={"file": ("scan.pdf", b"%PDF-1.4 \x00", "application/pdf")}
    )
    assert res.status_code == 422
    # Our own report is a real text PDF, so it doubles as a parser check.
    pdf = client.get("/api/students/STU-0001/report.pdf").content
    assert "Machine Learning Engineer" in extract_resume_text("report.pdf", pdf)


def test_older_databases_gain_the_new_column() -> None:
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.execute(
        "CREATE TABLE courses_completed (id INTEGER PRIMARY KEY, student_id TEXT, skill_id TEXT, date TEXT, resource_id TEXT)"
    )
    init_schema(conn)
    init_schema(conn)
    assert "path_marker" in {r[1] for r in conn.execute("PRAGMA table_info(courses_completed)")}
    conn.close()


def test_mentor_route_is_registered_once() -> None:
    paths = Path(main_module.__file__).read_text(encoding="utf-8")
    assert paths.count('@app.post("/api/students/{student_id}/mentor"') == 1

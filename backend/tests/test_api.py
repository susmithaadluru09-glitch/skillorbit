"""API integration and latency tests for SkillOrbit FastAPI backend."""

from __future__ import annotations

import os
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.auth import DEMO_FACULTY_EMAIL, DEMO_PASSWORD
from app.csv_importer import SAMPLE_BAD_CSV, SAMPLE_GOOD_CSV
from app.main import app


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    db_file = tmp_path / "test_skillorbit.db"
    monkeypatch.setenv("SKILLORBIT_DB_PATH", str(db_file))
    with TestClient(app) as c:
        login = {"email": DEMO_FACULTY_EMAIL, "password": DEMO_PASSWORD, "role": "faculty"}
        assert c.post("/api/auth/login", json=login).status_code == 200
        yield c


def test_health_and_constellation(client: TestClient) -> None:
    r = client.get("/api/health")
    assert r.status_code == 200
    data = r.json()
    assert data["synthetic_data"] is True
    assert data["counts"]["students"] == 300
    assert data["counts"]["skills"] == 40
    assert data["counts"]["roles"] == 8

    c = client.get("/api/constellation")
    assert c.status_code == 200
    cdata = c.json()
    assert len(cdata["nodes"]) == 40
    assert len(cdata["edges"]) > 30


def test_student_dashboard_and_mark_complete_updates_immediately(client: TestClient) -> None:
    t0 = time.perf_counter()
    res = client.get("/api/students/STU-0001/dashboard")
    elapsed_ms = (time.perf_counter() - t0) * 1000
    assert res.status_code == 200
    assert elapsed_ms < 500, f"Student dashboard took {elapsed_ms:.1f}ms (> 500ms)"

    before = res.json()
    assert len(before["role_matches"]) == 8
    assert len(before["learning_path"]) > 0
    first_item = before["learning_path"][0]
    before_match = before["active_role_match"]["match_pct"]

    complete_res = client.post(
        "/api/students/STU-0001/complete",
        json={"skill_id": first_item["skill_id"], "resource_id": first_item["resource_id"]},
    )
    assert complete_res.status_code == 200
    after = complete_res.json()
    assert after["active_role_match"]["match_pct"] >= before_match

    # Verify proficiency for the completed skill increased or updated
    after_skill = next(s for s in after["skills"] if s["skill_id"] == first_item["skill_id"])
    assert after_skill["proficiency"] >= (first_item["current_proficiency"] or 0.0)


def test_faculty_overview_latency_and_csv_import(client: TestClient) -> None:
    t0 = time.perf_counter()
    res = client.get("/api/faculty/overview")
    elapsed_ms = (time.perf_counter() - t0) * 1000
    assert res.status_code == 200
    assert elapsed_ms < 500, f"Faculty overview took {elapsed_ms:.1f}ms (> 500ms)"
    body = res.json()
    assert body["total_students"] == 300
    assert len(body["clusters"]) == 5
    assert body["flagged_count"] > 0

    # Good CSV upload -> accepted
    good_resp = client.post(
        "/api/faculty/import-csv",
        files={"file": ("good.csv", SAMPLE_GOOD_CSV.encode("utf-8"), "text/csv")},
    )
    assert good_resp.status_code == 200
    good_data = good_resp.json()
    assert good_data["ok"] is True
    assert good_data["accepted_rows"] == 5

    # Verify new student is immediately queryable
    new_stu = client.get("/api/students/STU-9001/dashboard")
    assert new_stu.status_code == 200
    assert new_stu.json()["student"]["name"] == "Anika Deshmukh"

    # Bad CSV upload -> 422 with row-level errors
    bad_resp = client.post(
        "/api/faculty/import-csv",
        files={"file": ("bad.csv", SAMPLE_BAD_CSV.encode("utf-8"), "text/csv")},
    )
    assert bad_resp.status_code == 422
    bad_data = bad_resp.json()
    assert bad_data["ok"] is False
    assert len(bad_data["errors"]) >= 4
    assert all("row" in e and "column" in e and "message" in e for e in bad_data["errors"])


def test_what_if_endpoint(client: TestClient) -> None:
    dash = client.get("/api/students/STU-0001/dashboard").json()
    gaps = dash["gaps"][:2]
    assert len(gaps) >= 1

    sim_resp = client.post(
        "/api/students/STU-0001/simulate",
        json={"skills": [{"skill_id": g["skill_id"], "proficiency": 95.0} for g in gaps]},
    )
    assert sim_resp.status_code == 200
    sim_data = sim_resp.json()
    assert sim_data["simulated_match"] > sim_data["baseline_match"]
    assert sim_data["match_delta"] > 0

    # Baseline remains unchanged
    dash_after = client.get("/api/students/STU-0001/dashboard").json()
    assert dash_after["active_role_match"]["match_pct"] == dash["active_role_match"]["match_pct"]


def test_study_planner_endpoint(client: TestClient) -> None:
    r_slow = client.get("/api/students/STU-0001/study-planner?hours_per_week=6")
    r_fast = client.get("/api/students/STU-0001/study-planner?hours_per_week=18")
    assert r_slow.status_code == 200 and r_fast.status_code == 200
    d_slow = r_slow.json()
    d_fast = r_fast.json()
    assert d_slow["total_weeks"] >= d_fast["total_weeks"]
    assert len(d_slow["weeks"]) == d_slow["total_weeks"]


def test_student_pdf_report_export(client: TestClient) -> None:
    res = client.get("/api/students/STU-0001/report.pdf")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("application/pdf")
    assert res.content.startswith(b"%PDF-1.4")
    assert res.content.rstrip().endswith(b"%%EOF")
    assert b"SkillOrbit - Student Skill & Career Report" in res.content
    assert b"STU-0001" in res.content


def test_resume_parse_and_confirm_workflow(client: TestClient) -> None:
    before = client.get("/api/students/STU-0001/dashboard").json()
    resume_txt = (
        "Experienced in Kubernetes orchestration, GitHub Actions CI/CD pipelines, and Docker containers."
    )
    parse_resp = client.post(
        "/api/students/STU-0001/resume-parse",
        files={"file": ("resume.txt", resume_txt.encode("utf-8"), "text/plain")},
    )
    assert parse_resp.status_code == 200
    suggestions = parse_resp.json()["suggestions"]
    suggested_ids = {s["skill_id"] for s in suggestions}
    assert {"kubernetes", "ci_cd", "docker"}.issubset(suggested_ids)

    # Parsing alone must NOT change stored student proficiency
    mid = client.get("/api/students/STU-0001/dashboard").json()
    assert mid["active_role_match"]["match_pct"] == before["active_role_match"]["match_pct"]

    # Confirming fills in skills with no evidence, and never overrides a measured score
    measured = next(k for k in before["skills"] if k["has_data"])
    unmeasured = next(k for k in before["skills"] if not k["has_data"])
    confirm_resp = client.post(
        "/api/students/STU-0001/confirm-skills",
        json={
            "skills": [
                {"skill_id": measured["skill_id"], "proficiency": 100.0},
                {"skill_id": unmeasured["skill_id"], "proficiency": 62.0},
            ]
        },
    )
    assert confirm_resp.status_code == 200
    after = {k["skill_id"]: k for k in confirm_resp.json()["skills"]}
    assert after[measured["skill_id"]]["proficiency"] == measured["proficiency"]
    filled = after[unmeasured["skill_id"]]
    assert filled["proficiency"] == 62.0
    assert filled["sources_present"] == ["self-reported"]
    assert filled["confidence"] == "Low"


def test_mentor_answers_from_student_data_and_refuses_out_of_scope(client: TestClient) -> None:
    dash = client.get("/api/students/STU-0001/dashboard").json()
    top_skill = dash["learning_path"][0]["skill_name"]

    # Grounded learning-path question (no API key required)
    r_next = client.post(
        "/api/students/STU-0001/mentor",
        json={"message": "What should I learn next?"},
    )
    assert r_next.status_code == 200
    d_next = r_next.json()
    assert d_next["out_of_scope"] is False
    assert d_next["used_llm"] is False
    assert top_skill in d_next["reply"]

    # Out-of-scope general trivia -> refused
    r_trivia = client.post(
        "/api/students/STU-0001/mentor",
        json={"message": "What is the capital of France?"},
    )
    assert r_trivia.status_code == 200
    assert r_trivia.json()["out_of_scope"] is True

    # Cross-student query -> refused
    r_other = client.post(
        "/api/students/STU-0001/mentor",
        json={"message": "Compare my grades to STU-0002"},
    )
    assert r_other.status_code == 200
    assert r_other.json()["out_of_scope"] is True

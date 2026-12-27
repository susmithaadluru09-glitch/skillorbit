"""Uploading a class: students, marks and logins from one file."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.auth import DEMO_FACULTY_EMAIL, DEMO_PASSWORD
from app.main import app


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("SKILLORBIT_DB_PATH", str(tmp_path / "import.db"))
    with TestClient(app) as c:
        login = {"email": DEMO_FACULTY_EMAIL, "password": DEMO_PASSWORD, "role": "faculty"}
        assert c.post("/api/auth/login", json=login).status_code == 200
        yield c


def _upload(client: TestClient, text: str | bytes):
    return client.post("/api/faculty/import-csv", files={"file": ("class.csv", text if isinstance(text, bytes) else text.encode())})


HEAD = "Roll No,Student Name,Branch,Sem,Career Role,Email,Python Programming,sql,Docker\n".replace("Docker", "Containers & Docker")


def test_sample_marks_sheet_adds_a_whole_class(client: TestClient) -> None:
    sheet = client.get("/api/faculty/sample-csv/marks").text
    result = _upload(client, sheet).json()
    assert result["ok"] and result["new_students"] == 10 and result["marks_added"] > 300
    assert client.get("/api/faculty/overview").json()["total_students"] == 310
    first = result["students"][0]
    dash = client.get(f"/api/students/{first['id']}/dashboard").json()
    assert sum(s["has_data"] for s in dash["skills"]) == first["marks"]
    assert dash["learning_path"] and dash["progress_over_time"]
    login = {"email": first["email"], "password": DEMO_PASSWORD, "role": "student"}
    assert client.post("/api/auth/login", json=login).json()["user"]["student_id"] == first["id"]


def test_same_file_twice_does_not_double_the_marks(client: TestClient) -> None:
    sheet = client.get("/api/faculty/sample-csv/marks").text
    first = _upload(client, sheet).json()
    again = _upload(client, sheet).json()
    assert again["ok"] and again["marks_added"] == 0 and again["new_students"] == 0
    assert again["marks_skipped"] == first["marks_added"]


def test_everyday_column_names_blank_cells_and_excel_files(client: TestClient) -> None:
    text = HEAD + "R1,José Núñez,B.Tech CS,4,Data Scientist,jose@college.test,81,,66\n\n"
    result = _upload(client, text.encode("cp1252")).json()
    assert result["marks_added"] == 2 and result["students"][0]["email"] == "jose@college.test"
    records = client.get("/api/students/R1/records").json()["records"]
    assert {(r["skill_id"], r["value"]) for r in records} == {("python", 81), ("docker", 66)}
    assert _upload(client, HEAD.replace(",", ";") + "R2;Mia;B.Tech CS;4;Data Scientist;;70;71;72\n").json()["marks_added"] == 3


def test_one_mistake_saves_nothing_and_is_explained(client: TestClient) -> None:
    text = HEAD + "R1,Good Row,CS,4,Data Scientist,,80,80,80\nR2,Bad Row,CS,4,Astronaut,faculty@skillorbit.test,abc,120,nan\n"
    res = _upload(client, text)
    assert res.status_code == 422
    assert {(e["row"], e["column"]) for e in res.json()["errors"]} == {
        (3, "target_role"), (3, "email"), (3, "Python Programming"), (3, "sql"), (3, "Containers & Docker"),
    }
    assert client.get("/api/students/R1/dashboard").status_code == 404


def test_misspelt_skill_column_gets_a_suggestion(client: TestClient) -> None:
    res = _upload(client, HEAD.replace("Python Programming", "Python Programing") + "R1,A,CS,4,Data Scientist,,1,2,3\n")
    assert "Did you mean 'Python Programming'?" in res.json()["errors"][0]["message"]


def test_demo_students_have_marks_in_most_skills(client: TestClient) -> None:
    dash = client.get("/api/students/STU-0001/dashboard").json()
    assert sum(s["has_data"] for s in dash["skills"]) >= 28
    assert [s["skill_id"] for s in dash["learning_path"]][0] == "linux"

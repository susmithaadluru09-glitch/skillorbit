"""New people asking for an account, and faculty deciding who gets in."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.auth import DEMO_FACULTY_EMAIL, DEMO_PASSWORD
from app.db import get_connection
from app.main import app

STUDENT = {
    "role": "student", "name": "Nadia Verma", "email": "nadia@college.test", "password": "nadias-password",
    "program": "B.Tech CS", "student_id": "cs-24-001", "semester": 3, "target_role": "data_scientist",
}
TEACHER = {"role": "faculty", "name": "Omar Reid", "email": "omar@college.test", "password": "omars-password", "program": "Mathematics"}


@pytest.fixture()
def anon(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("SKILLORBIT_DB_PATH", str(tmp_path / "signup.db"))
    with TestClient(app) as c:
        yield c


@pytest.fixture()
def faculty(anon: TestClient) -> TestClient:
    c = TestClient(app)
    assert _login(c, DEMO_FACULTY_EMAIL, DEMO_PASSWORD, "faculty").status_code == 200
    return c


def _login(client: TestClient, email: str, password: str, role: str):
    return client.post("/api/auth/login", json={"email": email, "password": password, "role": role})


def _enter(client: TestClient, person: dict):
    return _login(client, person["email"], person["password"], person["role"])


def _ask(client: TestClient, person: dict, **changes):
    return client.post("/api/auth/signup", json={**person, **changes})


def _waiting(faculty: TestClient) -> list[dict]:
    return faculty.get("/api/faculty/signups").json()["requests"]


def _decide(faculty: TestClient, approve: bool = True):
    return faculty.post(f"/api/faculty/signups/{_waiting(faculty)[0]['id']}", json={"approve": approve})


def test_new_student_waits_then_gets_their_own_record(anon: TestClient, faculty: TestClient) -> None:
    assert _ask(anon, STUDENT).status_code == 202
    refused = _enter(anon, STUDENT)
    assert refused.status_code == 403 and "waiting" in refused.json()["detail"]
    assert _login(anon, STUDENT["email"], "wrong-password", "student").status_code == 401
    assert _ask(anon, STUDENT).status_code == 409
    assert _waiting(faculty)[0]["record_name"] is None
    assert _decide(faculty).json() == {"requests": []}
    assert _enter(anon, STUDENT).json()["user"]["student_id"] == "CS-24-001"
    assert anon.get("/api/students/CS-24-001/dashboard").status_code == 200
    assert anon.get("/api/students/STU-0001/dashboard").status_code == 403
    assert anon.get("/api/faculty/signups").status_code == 403


def test_faculty_sign_up_gives_nothing_until_approved(anon: TestClient, faculty: TestClient) -> None:
    assert _ask(anon, TEACHER).status_code == 202
    assert _enter(anon, TEACHER).status_code == 403
    assert anon.get("/api/faculty/overview").status_code == 401
    _decide(faculty)
    assert _enter(anon, TEACHER).status_code == 200
    assert anon.get("/api/faculty/overview").status_code == 200


def test_roll_number_links_to_marks_already_uploaded(anon: TestClient, faculty: TestClient) -> None:
    sheet = faculty.get("/api/faculty/sample-csv/marks").content
    upload = lambda: faculty.post("/api/faculty/import-csv", files={"file": ("c.csv", sheet)}).json()  # noqa: E731
    imported = upload()["students"][0]
    assert _ask(anon, STUDENT, student_id=imported["id"].lower(), name=imported["name"]).status_code == 202
    assert _waiting(faculty)[0]["record_name"] == imported["name"]
    _decide(faculty)
    assert _login(anon, imported["email"], DEMO_PASSWORD, "student").status_code == 401
    # Uploading the class again must not take the student's own email away.
    assert upload()["ok"]
    assert _enter(anon, STUDENT).json()["user"]["student_id"] == imported["id"]
    dash = anon.get(f"/api/students/{imported['id']}/dashboard").json()
    assert sum(s["has_data"] for s in dash["skills"]) == imported["marks"]


def test_uploaded_student_can_claim_the_login_with_the_same_email(anon: TestClient, faculty: TestClient) -> None:
    sheet = faculty.get("/api/faculty/sample-csv/marks").content
    first, second = faculty.post("/api/faculty/import-csv", files={"file": ("c.csv", sheet)}).json()["students"][:2]
    assert _ask(anon, STUDENT, email=first["email"], student_id=second["id"]).status_code == 409
    assert _ask(anon, STUDENT, email=first["email"], student_id=first["id"]).status_code == 202
    _decide(faculty)
    assert _login(anon, first["email"], STUDENT["password"], "student").status_code == 200


def test_marks_uploaded_after_sign_up_reach_the_student(anon: TestClient, faculty: TestClient) -> None:
    _ask(anon, STUDENT)
    _decide(faculty)
    text = "Roll No,Name,Program,Semester,Target Role,Python Programming\ncs-24-001,Nadia Verma,B.Tech CS,3,Data Scientist,77\n"
    result = faculty.post("/api/faculty/import-csv", files={"file": ("c.csv", text.encode())}).json()
    assert result["new_students"] == 0 and result["marks_added"] == 1
    _enter(anon, STUDENT)
    assert anon.get("/api/students/CS-24-001/records").json()["records"][0]["value"] == 77


def test_an_account_in_use_cannot_be_taken_over(anon: TestClient, faculty: TestClient) -> None:
    _ask(anon, STUDENT)
    _decide(faculty)
    thief = {**STUDENT, "email": "thief@college.test", "password": "thief-password"}
    assert _ask(anon, thief).status_code == 202
    assert _waiting(faculty)[0]["in_use_by"] == STUDENT["email"]
    assert _decide(faculty).status_code == 409
    assert _enter(anon, thief).status_code == 403
    assert _enter(anon, STUDENT).status_code == 200


def test_declined_people_can_correct_their_details(anon: TestClient, faculty: TestClient) -> None:
    _ask(anon, STUDENT)
    assert _decide(faculty, approve=False).json() == {"requests": []}
    assert "turned this request down" in _enter(anon, STUDENT).json()["detail"]
    assert _ask(anon, STUDENT, student_id="CS-24-002").status_code == 202
    _decide(faculty)
    assert _enter(anon, STUDENT).json()["user"]["student_id"] == "CS-24-002"


@pytest.mark.parametrize("change", [
    {"name": "  "}, {"email": "nadia"}, {"password": "short"}, {"program": " "}, {"student_id": ""}, {"student_id": "a/b"},
    {"target_role": "astronaut"}, {"semester": 13}, {"role": "admin"},
])
def test_incomplete_requests_are_refused(anon: TestClient, change: dict) -> None:
    assert _ask(anon, STUDENT, **change).status_code == 422


def test_passwords_are_never_stored_or_shown(anon: TestClient, faculty: TestClient) -> None:
    _ask(anon, STUDENT)
    assert "password" not in str(_waiting(faculty))
    with get_connection() as conn:
        assert conn.execute("SELECT password_hash FROM signup_requests").fetchone()[0].startswith("scrypt$")
    _decide(faculty)
    with get_connection() as conn:
        assert conn.execute("SELECT password_hash FROM signup_requests").fetchone()[0] == ""


def test_reset_lets_students_sign_up_again(anon: TestClient, faculty: TestClient) -> None:
    _ask(anon, STUDENT)
    _decide(faculty)
    assert faculty.post("/api/faculty/reset-demo").status_code == 200
    assert _ask(anon, STUDENT).status_code == 202

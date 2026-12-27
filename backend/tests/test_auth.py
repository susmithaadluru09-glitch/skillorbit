"""Who can sign in, who can see what, and who can change it."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.auth import DEMO_FACULTY_EMAIL, DEMO_PASSWORD
from app.db import get_connection
from app.main import app


@pytest.fixture()
def anon(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("SKILLORBIT_DB_PATH", str(tmp_path / "auth.db"))
    with TestClient(app) as c:
        yield c


def _email(sid: str) -> str:
    with get_connection() as conn:
        return conn.execute("SELECT email FROM users WHERE student_id = ?", (sid,)).fetchone()[0]


def _login(client: TestClient, email: str, role: str, password: str = DEMO_PASSWORD):
    return client.post("/api/auth/login", json={"email": email, "password": password, "role": role})


@pytest.fixture()
def faculty(anon: TestClient) -> TestClient:
    assert _login(anon, DEMO_FACULTY_EMAIL, "faculty").status_code == 200
    return anon


@pytest.fixture()
def student(anon: TestClient) -> TestClient:
    assert _login(anon, _email("STU-0001"), "student").status_code == 200
    return anon


PUBLIC = {
    "/api/health", "/api/constellation", "/api/public/cohort", "/api/public/students/{student_id}",
    "/api/auth/login", "/api/auth/logout", "/api/auth/me", "/api/auth/demo", "/api/auth/signup",
}
# What a student may call, and only for their own id.
STUDENT_ALLOWED = {
    ("GET", "/api/students/{student_id}/dashboard"), ("POST", "/api/students/{student_id}/simulate"),
    ("GET", "/api/students/{student_id}/study-planner"), ("GET", "/api/students/{student_id}/report.pdf"),
    ("POST", "/api/students/{student_id}/resume-parse"), ("POST", "/api/students/{student_id}/mentor"),
    ("GET", "/api/students/{student_id}/tutor"), ("GET", "/api/students/sample-resume"), ("GET", "/api/students/{student_id}/records"),
}

# Practice is the one thing a student writes. It has its own table and never touches their marks (see test_tutor.py).
PRACTICE = {("POST", f"/api/students/{{student_id}}/tutor/{step}") for step in ("question", "answer", "hint", "give-up")}


def _operations() -> list[tuple[str, str]]:
    return [(m.upper(), path) for path, item in app.openapi()["paths"].items() for m in item]


def _call(client: TestClient, method: str, path: str, sid: str = "STU-0001") -> int:
    url = path.format(student_id=sid, kind="assessment" if "records" in path else "good", record_id=1, request_id=1)
    body = None
    if method in ("POST", "PATCH"):
        body = {
            "skill_id": "python", "score": 50, "value": 50, "kind": "assessment", "date": "2026-12-01", "target_role": "ml_engineer",
            "skills": [{"skill_id": "python", "proficiency": 50}], "message": "hi", "role": "student",
            "name": "X", "email": "x@college.test", "password": "long-enough", "program": "P", "approve": True,
        }
    if path.endswith("import-csv"):
        return client.post(url, files={"file": ("a.csv", b"x")}).status_code
    if path.endswith("resume-parse"):
        return client.post(url, data={"resume_text": "Python"}).status_code
    return client.request(method, url, json=body).status_code


def test_every_private_route_refuses_visitors(anon: TestClient) -> None:
    checked = [(m, p) for m, p in _operations() if p not in PUBLIC]
    assert len(checked) >= 20
    assert {op: _call(anon, *op) for op in checked} == {op: 401 for op in checked}


def test_students_can_only_read_and_only_their_own_record(student: TestClient) -> None:
    with get_connection() as conn:
        before = "\n".join(line for line in conn.iterdump() if "login_events" not in line)
    for op in _operations():
        if op[1] in PUBLIC:
            continue
        if op in PRACTICE:
            assert _call(student, *op, sid="STU-0002") == 403, op
            continue
        expected = 200 if op in STUDENT_ALLOWED else 403
        assert _call(student, *op) == expected, op
        if op in STUDENT_ALLOWED and "{student_id}" in op[1]:
            assert _call(student, *op, sid="STU-0002") == 403, op
    with get_connection() as conn:
        after = "\n".join(line for line in conn.iterdump() if "login_events" not in line)
    assert after == before


def test_public_pages_do_not_name_students(anon: TestClient) -> None:
    text = anon.get("/api/public/cohort").text
    with get_connection() as conn:
        names = [r[0] for r in conn.execute("SELECT name FROM students")]
    assert not [n for n in names if n in text]
    assert "STU-" not in text
    assert anon.get("/api/public/students/STU-0002").status_code == 404
    assert anon.get("/api/constellation?student_id=STU-0002").status_code == 401
    assert "support_flags" not in anon.get("/api/public/students/STU-0001").json()


def test_sign_in_is_saved_and_sign_out_ends_it(anon: TestClient) -> None:
    email = _email("STU-0001")
    assert anon.get("/api/auth/me").json() == {"user": None}
    res = _login(anon, f"  {email.upper()} ", "student")
    assert res.json()["user"]["student_id"] == "STU-0001"
    cookie = res.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie
    with get_connection() as conn:
        assert conn.execute("SELECT success FROM login_events WHERE email = ?", (email,)).fetchone()[0] == 1
        assert conn.execute("SELECT last_login_at FROM users WHERE email = ?", (email,)).fetchone()[0]
        token = anon.cookies["skillorbit_session"]
        assert token not in "\n".join(conn.iterdump())
    anon.post("/api/auth/logout")
    anon.cookies.set("skillorbit_session", token)
    assert anon.get("/api/students/STU-0001/dashboard").status_code == 401


def test_wrong_details_are_refused_the_same_way(anon: TestClient) -> None:
    wrong = _login(anon, DEMO_FACULTY_EMAIL, "faculty", "nope")
    unknown = _login(anon, "nobody@college.test", "faculty")
    assert (wrong.status_code, wrong.json()) == (unknown.status_code, unknown.json())
    assert wrong.status_code == 401
    mismatch = _login(anon, DEMO_FACULTY_EMAIL, "student")
    assert mismatch.status_code == 403 and "faculty account" in mismatch.json()["detail"]
    assert _login(anon, "not-an-email", "student").status_code == 422


def test_repeated_wrong_passwords_are_slowed_down(anon: TestClient) -> None:
    for _ in range(5):
        assert _login(anon, DEMO_FACULTY_EMAIL, "faculty", "nope").status_code == 401
    assert _login(anon, DEMO_FACULTY_EMAIL, "faculty").status_code == 429
    assert _login(anon, _email("STU-0002"), "student").status_code == 200


def test_expired_sessions_stop_working(faculty: TestClient) -> None:
    with get_connection() as conn, conn:
        conn.execute("UPDATE sessions SET expires_at = '2020-01-01T00:00:00+00:00'")
    assert faculty.get("/api/students").status_code == 401


def test_faculty_edits_are_saved_and_the_student_sees_them(faculty: TestClient) -> None:
    url = "/api/students/STU-0001"
    before = faculty.get(f"{url}/dashboard").json()["active_role_match"]["match_pct"]
    added = faculty.post(f"{url}/records", json={"kind": "assessment", "skill_id": "python", "value": 40, "date": "2026-12-20"})
    record = next(r for r in added.json()["records"] if r["kind"] == "assessment" and r["value"] == 40)
    low = faculty.get(f"{url}/dashboard").json()["active_role_match"]["match_pct"]
    faculty.patch(f"{url}/records/assessment/{record['id']}", json={"value": 99})
    high = faculty.get(f"{url}/dashboard").json()["active_role_match"]["match_pct"]
    assert low < before < high

    renamed = faculty.patch(url, json={"name": "New Name", "semester": 7, "email": "New@College.test", "password": "a-new-secret"})
    assert renamed.status_code == 200
    log = [c["summary"] for c in renamed.json()["changes"]]
    assert "40 on 2026-12-20 to 99 on 2026-12-20" in log[1]
    assert "password" in log[0] and "a-new-secret" not in log[0]

    faculty.post("/api/auth/logout")
    assert _login(faculty, "new@college.test", "student", "a-new-secret").status_code == 200
    seen = faculty.get(f"{url}/dashboard").json()
    assert seen["student"]["name"] == "New Name" and seen["active_role_match"]["match_pct"] == high


def test_faculty_can_delete_but_only_from_the_right_student(faculty: TestClient) -> None:
    records = faculty.get("/api/students/STU-0001/records").json()["records"]
    first = records[0]
    path = f"records/{first['kind']}/{first['id']}"
    assert faculty.delete(f"/api/students/STU-0002/{path}").status_code == 404
    left = faculty.delete(f"/api/students/STU-0001/{path}").json()["records"]
    assert len(left) == len(records) - 1
    assert faculty.delete(f"/api/students/STU-0001/{path}").status_code == 404


@pytest.mark.parametrize(
    "body",
    [
        {"kind": "assessment", "skill_id": "python", "value": 101, "date": "2026-12-01"},
        {"kind": "assessment", "skill_id": "python", "date": "2026-12-01"},
        {"kind": "assessment", "skill_id": "python", "value": 50, "date": "2099-01-01"},
        {"kind": "exam", "skill_id": "python", "value": 50, "date": "2026-12-01"},
    ],
)
def test_bad_records_are_refused(faculty: TestClient, body: dict) -> None:
    assert faculty.post("/api/students/STU-0001/records", json=body).status_code == 422


def test_faculty_can_add_accounts_that_work(faculty: TestClient) -> None:
    body = {
        "role": "student", "name": "Asha K", "email": "asha@college.test", "password": "first-password",
        "program": "B.Tech Computer Science", "semester": 3, "target_role": "ml_engineer",
    }
    sid = faculty.post("/api/faculty/accounts", json=body).json()["student_id"]
    assert faculty.post("/api/faculty/accounts", json=body).status_code == 409
    assert faculty.post("/api/faculty/accounts", json={**body, "email": "b@college.test", "password": "short"}).status_code == 422
    assert _login(faculty, "asha@college.test", "student", "first-password").status_code == 200
    data = faculty.get(f"/api/students/{sid}/dashboard").json()
    assert data["learning_path"] and not any(s["has_data"] for s in data["skills"])


def test_reset_keeps_faculty_signed_in_and_imports_get_accounts(faculty: TestClient) -> None:
    csv = faculty.get("/api/faculty/sample-csv/good").content
    assert faculty.post("/api/faculty/import-csv", files={"file": ("good.csv", csv)}).status_code == 200
    assert _email("STU-9001").startswith("anika.deshmukh")
    assert faculty.post("/api/faculty/reset-demo").status_code == 200
    assert faculty.get("/api/students").json()["total"] == 300
    with get_connection() as conn:
        assert conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 301


def test_demo_logins_can_be_switched_off(anon: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    demo = anon.get("/api/auth/demo").json()
    for role in ("student", "faculty"):
        assert _login(anon, demo[role]["email"], role, demo[role]["password"]).status_code == 200
    monkeypatch.setenv("SKILLORBIT_DEMO_LOGINS", "0")
    assert anon.get("/api/auth/demo").json() == {"student": None, "faculty": None}


def test_the_session_cookie_is_https_only_when_hosted(anon: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    login = {**anon.get("/api/auth/demo").json()["faculty"], "role": "faculty"}
    assert "secure" not in anon.post("/api/auth/login", json=login).headers["set-cookie"].lower()
    monkeypatch.setenv("RENDER", "true")
    assert "secure" in anon.post("/api/auth/login", json=login).headers["set-cookie"].lower()

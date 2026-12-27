"""The paper's algorithm: knowledge tracing, the ZPD policy, practice records and the hint check."""

from __future__ import annotations

import json
import random
from pathlib import Path

import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import mtakt, tutor
from app.auth import DEMO_FACULTY_EMAIL, DEMO_PASSWORD
from app.catalog import ROLES, SKILLS
from app.code_check import check_code, edit_distance
from app.db import get_connection
from app.engine import load_catalog_maps
from app import hints
from app.hints import check_hint, key_status, llm_candidates, make_hint, planted_hints, template_hint
from app.knowledge import FACTS, QUESTIONS, TERMS
from app.main import app
from app.telemetry import random_learner, soft_signals

ME = "/api/students/STU-0001/tutor"
MARKS = ("assessments", "projects", "courses_completed", "self_reports", "students")


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("SKILLORBIT_DB_PATH", str(tmp_path / "tutor.db"))
    with TestClient(app) as c:
        yield c


def _login(client: TestClient, role: str) -> None:
    account = client.get("/api/auth/demo").json()[role]
    assert client.post("/api/auth/login", json={**account, "role": role}).status_code == 200


def _marks() -> str:
    with get_connection() as conn:
        return json.dumps([[tuple(r) for r in conn.execute(f"SELECT * FROM {t}")] for t in MARKS])


def _latest() -> dict:
    with get_connection() as conn:
        return dict(conn.execute("SELECT * FROM practice ORDER BY id DESC LIMIT 1").fetchone())


def _learner(seed: str = "a") -> list[dict]:
    return random_learner(random.Random(seed), [r["id"] for r in ROLES])


# ---- MT-AKT ----

def test_the_website_model_matches_the_trained_one() -> None:
    torch = pytest.importorskip("torch")
    from train_mtakt import MTAKT

    model = MTAKT()
    with np.load(mtakt.MODEL_DIR / "mtakt.npz") as saved:
        model.load_state_dict({k: torch.from_numpy(saved[k]) for k in saved.files})
    model.eval()
    for seed in "abc":
        items = _learner(seed)
        batch = {k: torch.from_numpy(v)[None] for k, v in mtakt.encode(items).items()}
        with torch.no_grad():
            chance, soft = model(batch)
        ours, ours_soft = mtakt.replay(items)
        assert np.allclose(chance.sigmoid()[0].numpy(), ours, atol=1e-4)
        assert np.allclose(soft.sigmoid()[0].numpy(), ours_soft, atol=1e-4)


def test_a_prediction_never_sees_the_answer_it_predicts() -> None:
    items = _learner()
    before = mtakt.replay(items)[0]
    changed = [*items[:10], *({**i, "correct": 1 - i["correct"], "solved": 1, "attempts": 5} for i in items[10:])]
    after = mtakt.replay(changed)[0]
    assert np.allclose(before[:11], after[:11]) and not np.allclose(before[11:], after[11:])


def test_right_answers_raise_the_prediction_and_old_ones_fade() -> None:
    base = {"skill_id": "git", "question_id": "q_git_2", "difficulty": 2, "solved": 1, "hints": 0, "benchmark": 40, "edit_distance": None}
    good = [{**base, "correct": 1, "attempts": 1, "seconds": 30, "at": f"2026-06-01T10:0{i}:00"} for i in range(8)]
    bad = [{**i, "correct": 0, "solved": 0, "attempts": 3} for i in good]
    after_good, after_bad = (mtakt.trace(x)["chance"]["git"] for x in (good, bad))
    assert after_good > after_bad + 0.3
    assert mtakt.trace(bad, "2026-12-01")["chance"]["git"] > after_bad  # Months later, old mistakes count for less.


def test_behaviour_is_measured_as_the_paper_describes() -> None:
    item = {"correct": 0, "solved": 1, "attempts": 4, "hints": 0, "benchmark": 40, "seconds": 40, "edit_distance": 0.1}
    persistence, decomposition, velocity = soft_signals(item)
    assert (persistence, round(decomposition, 2), velocity) == (1.0, 0.9, 0.5)
    quit_early = soft_signals({**item, "solved": 0, "attempts": 1, "hints": 3, "edit_distance": None, "seconds": 400})
    assert quit_early[0] == 0 and quit_early[1] is None and quit_early[2] < 0.1
    assert soft_signals({**item, "correct": 1})[0] is None


def test_the_results_table_is_the_measured_one() -> None:
    table = {m["model"]: m for m in mtakt.evaluation()["models"]}
    for name, row in table.items():
        runs = [json.loads(p.read_text())["auc"] for p in mtakt.MODEL_DIR.glob(f"result_{name}_*.json")]
        assert row["runs"] == len(runs) and row["auc"] == round(float(np.mean(runs)), 3)
    assert set(table) == {"bkt", "dkt", "akt", "mtakt"}


# ---- ZPD policy ----

def test_the_limits_are_the_ones_in_the_paper() -> None:
    assert [tutor.pathway(c) for c in (0.449, 0.45, 0.70, 0.701)] == ["remediation", "scaffolding", "scaffolding", "advancement"]


def test_the_policy_follows_the_prerequisite_graph(client: TestClient) -> None:
    with get_connection() as conn:
        catalog = load_catalog_maps(conn)
    chance = {s["id"]: 0.9 for s in SKILLS}

    def choose(current: str, **changes: float) -> dict:
        return tutor.choose_target({**chance, **changes}, current, catalog, "ml_engineer")

    back = choose("nlp_llms", nlp_llms=0.2, deep_learning=0.3, scikit_learn=0.4, linear_algebra=0.1)
    assert [t["skill_id"] for t in back["trail"]] == ["nlp_llms", "deep_learning", "linear_algebra"]
    assert choose("scikit_learn", scikit_learn=0.3)["target_id"] == "scikit_learn"
    stay = choose("scikit_learn", scikit_learn=0.6)
    assert (stay["pathway"], stay["target_id"]) == ("scaffolding", "scikit_learn")
    onward = choose("scikit_learn", mlops=0.5, nlp_llms=0.4)
    assert onward["pathway"] == "advancement" and onward["target_id"] in catalog["dependents_by_skill"]["scikit_learn"]
    # Everything needed is only "in good shape" when nothing the career needs is still low.
    assert "everything" in choose("scikit_learn")["reason"]
    blocked = choose("git", scikit_learn=0.5, statistics=0.2)
    assert blocked["target_id"] == "statistics" and "everything" not in blocked["reason"]


# ---- Hint check ----

def test_every_built_in_hint_passes_and_every_planted_mistake_is_caught() -> None:
    assert {q["skill_id"] for q in QUESTIONS.values()} == {s["id"] for s in SKILLS} == set(FACTS) == set(TERMS)
    assert [(q["id"], n) for q in QUESTIONS.values() for n in (1, 2, 3) if check_hint(template_hint(q, n), q)] == []
    planted = planted_hints()
    assert len(planted) > 400
    assert [h for _, h, q in planted if check_hint(h, q) is None] == []


def test_a_hint_may_not_hand_over_the_answer() -> None:
    assert "answer away" in check_hint("The answer is git revert.", QUESTIONS["q_git_3"])
    drift = QUESTIONS["q_mlops_2"]
    assert "answer away" in check_hint(FACTS["mlops"][0], drift)
    for level in (1, 2, 3):
        assert "data drift" not in template_hint(drift, level).lower()
    assert "____ means live data" in template_hint(drift, 2)


def test_gemini_hints_go_through_the_same_check(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    question, sent = QUESTIONS["q_python_2"], []

    def reply(lines: list[str], status: int = 200, body: object = None) -> httpx.Client:
        def handle(request: httpx.Request) -> httpx.Response:
            sent.append(request)
            steps = [
                {"type": "thought", "signature": "x", "summary": [{"type": "text", "text": "Private thinking."}]},
                {"type": "model_output", "content": [{"type": "text", "text": "\n".join(lines)}]},
            ]
            return httpx.Response(status, json=body if body is not None else {"status": "completed", "steps": steps})
        return httpx.Client(transport=httpx.MockTransport(handle))

    wrong = "A list cannot be changed after it is created, while a tuple can. What follows?"
    right = f"{FACTS['python'][0]} What does that mean for t[0]?"
    env = tmp_path / ".env"
    monkeypatch.setenv("SKILLORBIT_ENV_FILE", str(env))
    # Off until the file has a key, even when one is set on the computer for other work.
    monkeypatch.setenv("GEMINI_API_KEY", "for-other-work")
    for text in (None, "", "GEMINI_API_KEY=\n", "GEMINI_API_KEY=clé\n"):
        if text is not None:
            env.write_text(text, encoding="utf-8")
        assert make_hint(question, 2, reply([right]))["source"] == "built in" and not sent
    assert "No key found" in key_status()

    env.write_text('# note\nGEMINI_API_KEY = "test-key"\n', encoding="utf-8-sig")
    hint = make_hint(question, 2, reply([wrong, right]))
    assert (hint["text"], hint["source"], len(hint["rejected"])) == (right, "language model", 1)
    request, body = sent[0], json.loads(sent[0].content)
    assert request.url.host == "generativelanguage.googleapis.com" and request.headers["x-goog-api-key"] == "test-key"
    assert body["store"] is False and "test-key" not in str(request.url) + request.content.decode()
    assert question["text"] in body["input"] and "STU-" not in body["input"]
    for client in (reply([wrong, wrong]), reply([], 429), reply([], body=[]), reply([], body={"steps": None})):
        assert make_hint(question, 2, client)["text"] == template_hint(question, 2)
    assert llm_candidates(question, 1, reply([right])) == [right]
    # A host passes the key as a setting, and a busy day ends with built-in hints, not a bill.
    env.unlink()
    monkeypatch.setenv("SKILLORBIT_GEMINI_KEY", "host-key")
    assert make_hint(question, 2, reply([right]))["source"] == "language model"
    assert sent[-1].headers["x-goog-api-key"] == "host-key"
    monkeypatch.setitem(hints._USED, "count", hints.DAILY_LIMIT)
    assert make_hint(question, 2, reply([right]))["source"] == "built in"


# ---- Student code ----

def test_answers_are_checked_without_running_them_as_python() -> None:
    task = QUESTIONS["code_python_1"]
    right = "def count_passed(marks):\n    return sum([1 for m in marks if m >= 50])"
    assert check_code(right, task["function"], task["tests"])[0]
    solved, why = check_code(right.replace(">=", ">"), task["function"], task["tests"])
    assert not solved and "should give" in why
    for attack in (
        "import os\ndef f(x): return 1", "def f(x): return __import__('os')", "def f(x): return open('a')",
        "def f(x): return ().__class__", "def f(x): return '{0.__class__}'.format(1)", "def f(x):\n while True: pass",
        "def f(x): return 9**9**9", "def f(x): return 'a'*999999999", "def f(x):\n a=[1]\n while True: a=a+a",
        "def f(x):\n a=[]\n a.append(a)\n return a", "def f(x): return f(x)", "def f(x):\n return " + "(" * 900,
        "def f(x): return eval('1')", "x = 1", "",
    ):
        assert check_code(attack, "f", [([1], 1)])[0] is False, attack


def test_small_fixes_count_as_less_change_than_rewrites() -> None:
    first = "def f(m):\n    n = 0\n    for x in m:\n        if x > 50:\n            n += 1\n    return n"
    assert edit_distance(first, first) == 0
    assert 0 < edit_distance(first, first.replace(">", ">=")) < 0.1 < edit_distance(first, "def f(m):\n    return len([x for x in m if x >= 50])")
    assert edit_distance(first, "def f(:") is None


# ---- Practice ----

def test_practice_is_recorded_and_never_changes_marks(client: TestClient) -> None:
    _login(client, "student")
    marks, before = _marks(), client.get(ME).json()
    question = client.post(f"{ME}/question", json={"skill_id": "docker"}).json()
    full = QUESTIONS[question["id"]]
    assert full["skill_id"] == "docker" and "answer" not in question and full["answer"] in question["options"]
    assert client.post(f"{ME}/question", json={}).json()["id"] == question["id"]  # Reloading doesn't swap the question.
    ref = {"question_id": question["id"]}
    assert client.post(f"{ME}/hint", json=ref).json()["level"] == 1
    first = client.post(f"{ME}/answer", json={**ref, "choice": full["wrong"][0]}).json()
    assert (first["solved"], first["done"], first["solution"]) == (False, False, None)
    assert client.post(f"{ME}/answer", json={**ref, "choice": "made up"}).status_code == 422
    assert client.post(f"{ME}/answer", json={**ref, "choice": full["answer"]}).json()["done"] is True
    row = _latest()
    assert {k: row[k] for k in ("student_id", "correct", "solved", "attempts", "hints", "source")} == {
        "student_id": "STU-0001", "correct": 0, "solved": 1, "attempts": 2, "hints": 1, "source": "live"}
    assert client.post(f"{ME}/answer", json={**ref, "choice": full["answer"]}).status_code == 409
    after = client.get(ME).json()
    assert after["answers"] == before["answers"] + 1 and after["recent"][0]["skill_id"] == "docker"
    assert _marks() == marks


def test_coding_answers_record_how_much_changed(client: TestClient) -> None:
    _login(client, "student")
    for _ in range(4):
        question = client.post(f"{ME}/question", json={"skill_id": "dsa"}).json()
        if question["kind"] == "code":
            break
        client.post(f"{ME}/give-up", json={"question_id": question["id"]})
    task = QUESTIONS[question["id"]]
    ref = {"question_id": question["id"]}
    code = f"{question['starter']}return 0"
    assert client.post(f"{ME}/answer", json={**ref, "code": question["starter"]}).status_code == 422
    assert client.post(f"{ME}/answer", json={**ref, "code": code}).json()["solved"] is False
    assert client.post(f"{ME}/answer", json={**ref, "code": code}).status_code == 422
    client.post(f"{ME}/answer", json={**ref, "code": code.replace("0", "12")})
    assert client.post(f"{ME}/question", json={}).json()["last_code"].endswith("12")
    client.post(f"{ME}/give-up", json=ref)
    row = _latest()
    assert row["question_id"] == task["id"] and row["solved"] == 0 and 0 < row["edit_distance"] < 0.3


def test_only_the_student_can_answer(client: TestClient) -> None:
    _login(client, "faculty")
    assert client.get(ME).json()["ready"] is True
    assert client.post(f"{ME}/question", json={}).status_code == 403
    client.post("/api/auth/logout")
    _login(client, "student")
    assert client.get("/api/students/STU-0002/tutor").status_code == 403
    assert client.post("/api/students/STU-0002/tutor/question", json={}).status_code == 403
    assert client.get("/api/faculty/tutor").status_code == 403
    assert client.post(f"{ME}/question", json={"skill_id": "nope"}).status_code == 404


def test_a_new_student_gets_no_guesses_until_they_have_practised(client: TestClient) -> None:
    _login(client, "faculty")
    created = client.post("/api/faculty/accounts", json={
        "role": "student", "name": "New Person", "email": "new@college.test", "password": "long-enough-1",
        "student_id": "NEW-1", "program": "B.Tech", "semester": 1, "target_role": "ml_engineer"})
    assert created.status_code == 201, created.text
    before = client.get("/api/faculty/tutor").json()
    assert before["not_enough_practice"] == 1 and sum(before["pathways"].values()) == 300
    client.post("/api/auth/logout")
    assert client.post("/api/auth/login", json={"email": "new@college.test", "password": "long-enough-1", "role": "student"}).status_code == 200
    url, seen = f"/api/students/{created.json()['student_id']}/tutor", []
    state = client.get(url).json()
    assert (state["ready"], state["decision"], state["skills"], state["answers"]) == (False, None, [], 0) and state["start"]
    for _ in range(state["answers_needed"]):
        assert client.get(url).json()["ready"] is False
        question = client.post(f"{url}/question", json={}).json()
        seen.append(question["id"])
        client.post(f"{url}/give-up", json={"question_id": question["id"]})
    assert client.get(url).json()["ready"] is True and len(set(seen[:3])) == 3
    client.post("/api/auth/logout")
    _login(client, "faculty")
    assert client.get("/api/faculty/tutor").json()["not_enough_practice"] == 0


def test_starting_again_keeps_practice_and_reset_rebuilds_it(client: TestClient) -> None:
    _login(client, "student")
    question = client.post(f"{ME}/question", json={}).json()
    client.post(f"{ME}/give-up", json={"question_id": question["id"]})
    with get_connection() as conn:
        count = conn.execute("SELECT COUNT(*) FROM practice").fetchone()[0]
    with TestClient(app):
        with get_connection() as conn:
            assert conn.execute("SELECT COUNT(*) FROM practice").fetchone()[0] == count
    client.post("/api/auth/login", json={"email": DEMO_FACULTY_EMAIL, "password": DEMO_PASSWORD, "role": "faculty"})
    assert client.post("/api/faculty/reset-demo").status_code == 200
    with get_connection() as conn:
        assert conn.execute("SELECT COUNT(*), SUM(source = 'live') FROM practice").fetchone()[:] == (count - 1, 0)

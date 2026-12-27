"""The adaptive tutor: MT-AKT state, Zone of Proximal Development policy, practice questions and checked hints."""

from __future__ import annotations

import random
import sqlite3
from datetime import datetime
from typing import Any

from fastapi import HTTPException
from pydantic import BaseModel, Field

from app import mtakt
from app.code_check import check_code, edit_distance
from app.hints import llm_enabled, make_hint
from app.knowledge import QUESTIONS
from app.telemetry import load_practice, save_practice, soft_signals

# The paper's limits: below the first the student goes back a step, above the second they move on.
REMEDIATE_BELOW = 0.45
ADVANCE_ABOVE = 0.70
MIN_ANSWERS = 5
MAX_ATTEMPTS = 6
MAX_SECONDS = {"choice": 600, "code": 3600}


class OpenInput(BaseModel):
    skill_id: str | None = None


class AnswerInput(BaseModel):
    question_id: str
    choice: str | None = Field(default=None, max_length=300)
    code: str | None = Field(default=None, max_length=3000)


class QuestionRef(BaseModel):
    question_id: str


def pathway(chance: float) -> str:
    if chance < REMEDIATE_BELOW:
        return "remediation"
    return "advancement" if chance > ADVANCE_ABOVE else "scaffolding"


def choose_target(chance: dict[str, float], current: str, catalog: dict[str, Any], role: str) -> dict[str, Any]:
    """Turn the predicted chance on the current skill into the next skill, following the prerequisite graph."""
    names = {s: v["name"] for s, v in catalog["skill_by_id"].items()}
    prereqs, dependents = catalog["prereqs_by_skill"], catalog["dependents_by_skill"]
    needed = {r["skill_id"]: float(r["weight"]) for r in catalog["role_reqs"].get(role, [])}
    way, target = pathway(chance[current]), current
    pct = lambda s: f"{round(chance[s] * 100)}%"

    if way == "remediation":
        # Walk back edge by edge, always to the weakest prerequisite, until one is no longer weak.
        trail = [current]
        while True:
            weak = [p for p in prereqs.get(trail[-1], []) if chance[p] <= ADVANCE_ABOVE and p not in trail]
            if not weak:
                break
            trail.append(min(weak, key=lambda p: (chance[p], p)))
            if chance[trail[-1]] >= REMEDIATE_BELOW:
                break
        target = trail[-1]
        if target == current:
            why = "what it builds on is solid" if prereqs.get(current) else "it doesn't build on another skill"
            reason = f"{names[current]} is at {pct(current)}, and {why}, so go back to its easier questions."
        else:
            reason = f"{names[current]} is at {pct(current)}. It builds on {names[target]}, which is at {pct(target)}, so strengthen that first."
    elif way == "scaffolding":
        trail = [current]
        reason = f"{names[current]} is at {pct(current)}: hard enough to learn from, within reach with hints. Stay on it."
    else:
        def ready(skill: str) -> bool:
            return chance[skill] <= ADVANCE_ABOVE and all(chance[p] >= REMEDIATE_BELOW for p in prereqs.get(skill, []))

        reachable = [s for s in dependents.get(current, []) if ready(s)]
        # Prefer the next skill in the graph that the career needs, then any other career skill, then what those
        # build on. Only when none of these is left is everything the career needs in good shape.
        foundations = {a for s in needed if chance[s] <= ADVANCE_ABOVE for a in catalog["ancestors_by_skill"][s]}
        options = [s for s in reachable if s in needed] or [s for s in needed if ready(s)] or [s for s in foundations if ready(s)]
        if options:
            target = max(options, key=lambda s: (needed.get(s, 0.0), chance[s], s))
            reason = f"{names[current]} is at {pct(current)}, so it's time to move on. {names[target]} is next, at {pct(target)}."
        else:
            reason = f"{names[current]} is at {pct(current)}, and so is everything your career needs. Keep it fresh with harder questions."
        trail = [current] if target == current else [current, target]
    return {
        "pathway": way, "current_id": current, "current_name": names[current], "current_chance": round(chance[current], 3),
        "target_id": target, "target_name": names[target], "target_chance": round(chance[target], 3),
        "trail": [{"skill_id": s, "skill_name": names[s], "chance": round(chance[s], 3)} for s in trail], "reason": reason,
    }


def _behaviour(items: list[dict[str, Any]], soft: dict[str, float]) -> list[dict[str, Any]]:
    seen = [soft_signals(i) for i in items[-mtakt.MAX_HISTORY:]]
    tested = mtakt.evaluation()["behaviour"]
    out = []
    for i, key in enumerate(("persistence", "decomposition", "velocity")):
        found = [s[i] for s in seen if s[i] is not None]
        out.append({
            # A forecast is shown only where testing found it better than guessing the usual value.
            "id": key, "score": round(soft[key] * 100) if found and tested[key]["rmse"] < 0.99 * tested[key]["rmse_guessing_average"] else None,
            "observed": round(sum(found) / len(found) * 100) if found else None, "evidence": len(found),
        })
    return out


def _student(conn: sqlite3.Connection, student_id: str) -> sqlite3.Row:
    row = conn.execute("SELECT id, target_role FROM students WHERE id = ?", (student_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail=f"Student '{student_id}' not found.")
    return row


def _first_skill(catalog: dict[str, Any], role: str) -> str:
    """Where someone with no practice starts: the career skill with the fewest prerequisites and the most weight."""
    reqs = catalog["role_reqs"].get(role) or [{"skill_id": "python", "weight": 1.0}]
    return min(reqs, key=lambda r: (len(catalog["ancestors_by_skill"][r["skill_id"]]), -float(r["weight"]), r["skill_id"]))["skill_id"]


def tutor_state(conn: sqlite3.Connection, student_id: str, catalog: dict[str, Any], today: str) -> dict[str, Any]:
    role = _student(conn, student_id)["target_role"]
    items = load_practice(conn, student_id)
    needed = {r["skill_id"] for r in catalog["role_reqs"].get(role, [])}
    names = {s: v["name"] for s, v in catalog["skill_by_id"].items()}
    answered: dict[str, int] = {}
    for i in items:
        answered[i["skill_id"]] = answered.get(i["skill_id"], 0) + 1
    base = {
        "synthetic_data": True, "answers": len(items), "answers_needed": MIN_ANSWERS,
        "simulated_answers": sum(i["source"] == "simulated" for i in items),
        "limits": {"remediate_below": REMEDIATE_BELOW, "advance_above": ADVANCE_ABOVE},
        "language_model": llm_enabled(),
        "recent": [
            {k: i[k] for k in ("skill_id", "difficulty", "attempts", "hints", "seconds", "benchmark", "at", "source")}
            | {"skill_name": names[i["skill_id"]], "kind": QUESTIONS[i["question_id"]]["kind"] if i["question_id"] in QUESTIONS else "choice",
               "correct": bool(i["correct"]), "solved": bool(i["solved"])}
            for i in reversed(items[-8:])
        ],
    }
    if len(items) < MIN_ANSWERS:
        # Too little to go on: say so instead of showing the model's average guess as if it were about this student.
        start = items[-1]["skill_id"] if items else _first_skill(catalog, role)
        return {**base, "ready": False, "start": {"skill_id": start, "skill_name": names[start]}, "decision": None, "skills": [], "behaviour": []}
    state = mtakt.trace(items, today)
    decision = choose_target(state["chance"], items[-1]["skill_id"], catalog, role)
    weights = state["attention"][decision["target_id"]]
    pull: dict[str, float] = {}
    for item, weight in zip(items[-mtakt.MAX_HISTORY:], weights):
        pull[item["skill_id"]] = pull.get(item["skill_id"], 0.0) + weight
    total = sum(pull.values()) or 1.0
    decision["evidence"] = [
        {"skill_id": s, "skill_name": names[s], "share": round(v / total, 3)}
        for s, v in sorted(pull.items(), key=lambda kv: -kv[1])[:3]
    ]
    return {
        **base, "ready": True, "start": None, "decision": decision,
        "skills": [
            {"skill_id": s, "skill_name": names[s], "chance": round(c, 3), "pathway": pathway(c), "answers": answered.get(s, 0), "in_career": s in needed}
            for s, c in state["chance"].items()
        ],
        "behaviour": _behaviour(items, state["soft"]),
    }


# ---- Practice: one open question per student, timed and judged on the server ----

def _now() -> datetime:
    return datetime.now()


def _public_question(question: dict[str, Any], student_id: str, session: sqlite3.Row | None = None) -> dict[str, Any]:
    out = {k: question[k] for k in ("id", "kind", "skill_id", "difficulty", "text", "benchmark")}
    if question["kind"] == "choice":
        options = [question["answer"], *question["wrong"]]
        random.Random(f"{student_id}{question['id']}").shuffle(options)
        out["options"] = options
    else:
        out["starter"] = question["starter"]
    out["attempts"] = session["attempts"] if session else 0
    out["hints_used"] = session["hints"] if session else 0
    out["last_code"] = session["last_code"] if session else None
    return out


def open_question(conn: sqlite3.Connection, student_id: str, catalog: dict[str, Any], today: str, skill_id: str | None) -> dict[str, Any]:
    """Return the question already open, or pick one on the target skill at the difficulty the policy asks for."""
    _student(conn, student_id)
    session = conn.execute("SELECT * FROM practice_open WHERE student_id = ?", (student_id,)).fetchone()
    if session and session["question_id"] in QUESTIONS and skill_id in (None, QUESTIONS[session["question_id"]]["skill_id"]):
        return _public_question(QUESTIONS[session["question_id"]], student_id, session)
    if skill_id is not None and skill_id not in catalog["skill_by_id"]:
        raise HTTPException(status_code=404, detail="That skill doesn't exist.")

    state = tutor_state(conn, student_id, catalog, today)
    if state["ready"]:
        target = skill_id or state["decision"]["target_id"]
        chance = next(s["chance"] for s in state["skills"] if s["skill_id"] == target)
        level = {"remediation": 1, "scaffolding": 2, "advancement": 3}[pathway(chance)]
    else:
        target, level = skill_id or state["start"]["skill_id"], 1
    seen: dict[str, int] = {}
    for n, item in enumerate(load_practice(conn, student_id)):
        # Simulated history doesn't mean this person has read the question.
        if item["source"] == "live":
            seen[item["question_id"]] = n + 1
    choices = [q for q in QUESTIONS.values() if q["skill_id"] == target]
    question = min(choices, key=lambda q: (q["id"] in seen, abs(q["difficulty"] - level), seen.get(q["id"], 0), q["kind"] == "choice", q["id"]))
    with conn:
        conn.execute(
            "INSERT OR REPLACE INTO practice_open (student_id, question_id, opened_at) VALUES (?, ?, ?)",
            (student_id, question["id"], _now().isoformat(timespec="milliseconds")),
        )
    return _public_question(question, student_id)


def _open_session(conn: sqlite3.Connection, student_id: str, question_id: str) -> tuple[sqlite3.Row, dict[str, Any]]:
    session = conn.execute("SELECT * FROM practice_open WHERE student_id = ?", (student_id,)).fetchone()
    if session is None or session["question_id"] != question_id or question_id not in QUESTIONS:
        raise HTTPException(status_code=409, detail="That question is no longer open. Load the next one.")
    return session, QUESTIONS[question_id]


def _finish(conn: sqlite3.Connection, session: sqlite3.Row, question: dict[str, Any], attempts: int, solved: bool, seconds: float, edits: tuple[float, int]) -> None:
    save_practice(conn, [{
        "student_id": session["student_id"], "skill_id": question["skill_id"], "question_id": question["id"],
        "difficulty": question["difficulty"], "correct": int(solved and attempts == 1 and session["hints"] == 0), "solved": int(solved),
        "attempts": max(1, attempts), "hints": session["hints"], "seconds": round(seconds, 1), "benchmark": question["benchmark"],
        "edit_distance": round(edits[0] / edits[1], 3) if edits[1] else None,
        "at": _now().isoformat(timespec="seconds"), "source": "live",
    }])
    conn.execute("DELETE FROM practice_open WHERE student_id = ?", (session["student_id"],))


def _elapsed(session: sqlite3.Row, question: dict[str, Any]) -> float:
    """Time to the first answer. Someone who walks away counts as slow, not as endlessly slow."""
    if session["first_seconds"] is not None:
        return session["first_seconds"]
    return min(MAX_SECONDS[question["kind"]], max(0.5, (_now() - datetime.fromisoformat(session["opened_at"])).total_seconds()))


def _solution(question: dict[str, Any]) -> dict[str, Any]:
    return {"answer": question.get("answer"), "facts": question["facts"]}


def answer_question(conn: sqlite3.Connection, student_id: str, body: AnswerInput) -> dict[str, Any]:
    session, question = _open_session(conn, student_id, body.question_id)
    total, count, code = session["edit_total"], session["edit_count"], None
    if question["kind"] == "choice":
        if body.choice not in (question["answer"], *question["wrong"]):
            raise HTTPException(status_code=422, detail="Choose one of the answers.")
        solved = body.choice == question["answer"]
        message = "That's right." if solved else "Not quite. Try again, or ask for a hint."
    else:
        code = body.code or ""
        if not code.strip() or code.strip() == question["starter"].strip():
            raise HTTPException(status_code=422, detail="Write your code first.")
        if code == session["last_code"]:
            raise HTTPException(status_code=422, detail="This is the same code as last time. Change something first.")
        solved, message = check_code(code, question["function"], question["tests"])
        change = edit_distance(session["last_code"], code) if session["last_code"] else None
        if change is not None:
            total, count = total + change, count + 1
    attempts, seconds = session["attempts"] + 1, _elapsed(session, question)
    done = solved or attempts >= MAX_ATTEMPTS
    with conn:
        if done:
            _finish(conn, session, question, attempts, solved, seconds, (total, count))
        else:
            conn.execute(
                "UPDATE practice_open SET attempts = ?, first_seconds = ?, last_code = ?, edit_total = ?, edit_count = ? WHERE student_id = ?",
                (attempts, seconds, code, total, count, student_id),
            )
    if done and not solved:
        message = "That was the last try. Here is how it works."
    return {"solved": solved, "done": done, "attempts": attempts, "message": message, "solution": _solution(question) if done else None}


def give_hint(conn: sqlite3.Connection, student_id: str, question_id: str) -> dict[str, Any]:
    session, question = _open_session(conn, student_id, question_id)
    level = min(3, session["hints"] + 1)
    hint = make_hint(question, level)
    with conn:
        conn.execute("UPDATE practice_open SET hints = ? WHERE student_id = ?", (level, student_id))
    return {**hint, "rejected": len(hint["rejected"])}


def give_up(conn: sqlite3.Connection, student_id: str, question_id: str) -> dict[str, Any]:
    session, question = _open_session(conn, student_id, question_id)
    with conn:
        _finish(conn, session, question, session["attempts"], False, _elapsed(session, question), (session["edit_total"], session["edit_count"]))
    return {"solved": False, "done": True, "attempts": session["attempts"], "message": "Here is how it works.", "solution": _solution(question)}


# Working out a student's state takes a few milliseconds, so the class view keeps each one until something changes.
_STATES: dict[tuple[str, str], tuple[tuple, dict[str, Any]]] = {}


def _cached_state(conn: sqlite3.Connection, row: sqlite3.Row, catalog: dict[str, Any], today: str) -> dict[str, Any]:
    key = (row["target_role"], row["latest"], row["answers"], today)
    place = (conn.execute("PRAGMA database_list").fetchone()["file"], row["id"])
    if place not in _STATES or _STATES[place][0] != key:
        _STATES[place] = (key, tutor_state(conn, row["id"], catalog, today))
    return _STATES[place][1]


def class_summary(conn: sqlite3.Connection, catalog: dict[str, Any], today: str) -> dict[str, Any]:
    """Where the class stands on the three pathways, average behaviour, and how well the model did in testing."""
    counts = {"remediation": 0, "scaffolding": 0, "advancement": 0}
    behaviour: dict[str, list[int]] = {"persistence": [], "decomposition": [], "velocity": []}
    fixes: dict[str, int] = {}
    waiting = 0
    for row in conn.execute(
        """
        SELECT s.id, s.target_role, MAX(p.id) AS latest, COUNT(p.id) AS answers
        FROM students s LEFT JOIN practice p ON p.student_id = s.id GROUP BY s.id
        """
    ).fetchall():
        state = _cached_state(conn, row, catalog, today)
        if not state["ready"]:
            waiting += 1
            continue
        decision = state["decision"]
        counts[decision["pathway"]] += 1
        if decision["pathway"] == "remediation":
            fixes[decision["target_name"]] = fixes.get(decision["target_name"], 0) + 1
        for b in state["behaviour"]:
            if b["observed"] is not None:
                behaviour[b["id"]].append(b["observed"])
    return {
        "synthetic_data": True, "pathways": counts, "not_enough_practice": waiting,
        "behaviour": {k: round(sum(v) / len(v)) if v else None for k, v in behaviour.items()},
        "strengthen_first": [{"skill_name": n, "students": c} for n, c in sorted(fixes.items(), key=lambda kv: (-kv[1], kv[0]))[:5]],
        "evaluation": mtakt.evaluation(),
    }

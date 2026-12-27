"""Practice telemetry: what is recorded for each question, and the behaviour measured from it.

One record is the paper's interaction tuple: the concept, whether the first try was right, the speed, the
number of tries and the time since the last question, plus hints used and how much the code changed.
"""

from __future__ import annotations

import math
import random
import sqlite3
from collections import defaultdict
from datetime import datetime, timedelta
from typing import Any

from app.catalog import ROLE_SKILLS, SKILL_PREREQUISITES, SKILLS
from app.knowledge import QUESTIONS

FIELDS = (
    "student_id", "skill_id", "question_id", "difficulty", "correct", "solved", "attempts", "hints",
    "seconds", "benchmark", "edit_distance", "at", "source",
)
SKILL_IDS = [s["id"] for s in SKILLS]
PREREQS: dict[str, list[str]] = defaultdict(list)
for _skill, _needs in SKILL_PREREQUISITES:
    PREREQS[_skill].append(_needs)


def soft_signals(item: dict[str, Any]) -> tuple[float | None, float | None, float]:
    """(persistence, decomposition, velocity) for one question, each 0 to 1, or None when it says nothing about it."""
    persistence = None
    if not item["correct"]:
        # Only a question that went wrong at first shows whether someone keeps going.
        persistence = 0.5 * item["solved"] + 0.3 * min(item["attempts"] - 1, 3) / 3 + 0.2 * (1 - min(item["hints"], 3) / 3)
    edit = item["edit_distance"]
    decomposition = None if edit is None else 1.0 - edit
    velocity = item["benchmark"] / (item["benchmark"] + max(1.0, item["seconds"]))
    return persistence, decomposition, velocity


def load_practice(conn: sqlite3.Connection, student_id: str) -> list[dict[str, Any]]:
    rows = conn.execute("SELECT * FROM practice WHERE student_id = ? ORDER BY at, id", (student_id,))
    return [dict(r) for r in rows]


def save_practice(conn: sqlite3.Connection, items: list[dict[str, Any]]) -> None:
    conn.executemany(
        f"INSERT INTO practice ({', '.join(FIELDS)}) VALUES ({', '.join(':' + f for f in FIELDS)})", items
    )


# ---- Simulated learners, used for the demo students and to train the model ----

_HARDNESS = {1: -0.9, 2: 0.1, 3: 1.0}


def simulate_practice(
    rng: random.Random, levels: dict[str, float], focus: list[str], end: datetime, count: int, student_id: str = "sim", growth: float = 1.0
) -> list[dict[str, Any]]:
    """Play one learner forward: ability grows with practice, fades with time and leans on prerequisites."""
    drive, method, pace = (min(1.0, max(0.0, rng.gauss(0.55, 0.22))) for _ in range(3))
    ability = dict(levels)
    touched: dict[str, datetime] = {}
    plan: list[tuple[float, str, int]] = []
    day = 0.0
    while len(plan) < count:
        skill = rng.choice(focus) if rng.random() < 0.85 else rng.choice(SKILL_IDS)
        if PREREQS[skill] and rng.random() < 0.25:
            skill = rng.choice(PREREQS[skill])
        for i in range(rng.randint(3, 6)):
            plan.append((day + i * 0.003, skill, min(3, 1 + rng.randint(0, 1) + i // 2)))
        day += rng.expovariate(1 / 3.5) + 0.2
    plan = plan[:count]
    start = end - timedelta(days=plan[-1][0])

    items = []
    for offset, skill, difficulty in plan:
        at = start + timedelta(days=offset)
        if skill in touched:
            faded = math.exp(-((at - touched[skill]).total_seconds() / 86400) / 45)
            ability[skill] = levels[skill] + (ability[skill] - levels[skill]) * faded
        touched[skill] = at
        needs = PREREQS[skill]
        support = sum(ability[p] for p in needs) / len(needs) if needs else ability[skill]
        logit = 1.25 * (0.75 * ability[skill] + 0.25 * support - _HARDNESS[difficulty])
        known = 1 / (1 + math.exp(-logit))
        code_id = f"code_{skill}_{difficulty}"
        is_code = code_id in QUESTIONS and rng.random() < 0.5
        question = QUESTIONS[code_id if is_code else f"q_{skill}_{difficulty}"]
        correct = rng.random() < (0.96 * known if is_code else 0.12 + 0.84 * known)
        attempts, hints, solved = 1, 0, correct
        while not solved and attempts < 6:
            if rng.random() > 0.25 + 0.7 * drive:
                break
            if hints < 3 and rng.random() < 0.55 - 0.35 * drive:
                hints += 1
            attempts += 1
            solved = rng.random() < 0.2 + 0.5 * known + 0.1 * hints
        ratio = math.exp(rng.gauss(0.75 * (0.55 - pace) * 2 + 0.6 * (0.5 - known), 0.3))
        edit = None
        if is_code and attempts > 1:
            edit = min(1.0, max(0.02, rng.gauss(0.75 - 0.6 * method, 0.1)))
        items.append({
            "student_id": student_id, "skill_id": skill, "question_id": question["id"], "difficulty": difficulty,
            "correct": int(correct), "solved": int(solved), "attempts": attempts, "hints": hints,
            "seconds": round(question["benchmark"] * ratio, 1), "benchmark": question["benchmark"],
            "edit_distance": None if edit is None else round(edit, 3), "at": at.isoformat(timespec="seconds"), "source": "simulated",
        })
        ability[skill] += growth * ((0.10 + 0.10 * drive) if solved else 0.03)
    return items


def role_focus(role: str) -> list[str]:
    return [skill for r, skill, _, _ in ROLE_SKILLS if r == role] or SKILL_IDS


def random_learner(rng: random.Random, roles: list[str]) -> list[dict[str, Any]]:
    """A made-up learner whose skills hang together along the prerequisite graph."""
    general = rng.gauss(0.1, 0.8)
    category = {s["category"]: rng.gauss(0, 0.5) for s in SKILLS}
    levels: dict[str, float] = {}
    kind = {s["id"]: s["category"] for s in SKILLS}

    def level(skill: str) -> float:
        if skill not in levels:
            own = general + category[kind[skill]] + rng.gauss(0, 0.6)
            needs = [level(p) for p in PREREQS[skill]]
            levels[skill] = 0.6 * own + 0.4 * (sum(needs) / len(needs)) - 0.1 if needs else own
        return levels[skill]

    for s in SKILL_IDS:
        level(s)
    return simulate_practice(rng, levels, role_focus(rng.choice(roles)), datetime(2026, 6, 1, 18), rng.randint(20, 80))


def ensure_demo_practice(conn: sqlite3.Connection) -> int:
    """Give the synthetic students a simulated practice history, once. Nobody else's record is touched."""
    if conn.execute("SELECT 1 FROM practice WHERE source = 'simulated' LIMIT 1").fetchone():
        return 0
    marks: dict[str, dict[str, float]] = defaultdict(dict)
    last: dict[str, str] = {}
    for sid, skill, score, latest in conn.execute(
        "SELECT student_id, skill_id, AVG(score), MAX(date) FROM assessments GROUP BY student_id, skill_id"
    ):
        marks[sid][skill] = score
        last[sid] = max(last.get(sid, ""), latest)
    items: list[dict[str, Any]] = []
    for sid, role in conn.execute("SELECT id, target_role FROM students WHERE id GLOB 'STU-0[0-3][0-9][0-9]'").fetchall():
        if not marks[sid] or conn.execute("SELECT 1 FROM practice WHERE student_id = ? LIMIT 1", (sid,)).fetchone():
            continue
        rng = random.Random(f"practice-{sid}")
        usual = sum(marks[sid].values()) / len(marks[sid])
        # Their marks already include what they learned, so little is added on top.
        levels = {s: (marks[sid].get(s, usual - 8) - 62) / 14 for s in SKILL_IDS}
        end = datetime.fromisoformat(last[sid]) + timedelta(hours=rng.randint(9, 20), minutes=rng.randint(0, 59))
        items += simulate_practice(rng, levels, role_focus(role), end, rng.randint(25, 60), sid, growth=0.25)
    with conn:
        save_practice(conn, items)
    return len(items)

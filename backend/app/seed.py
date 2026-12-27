"""Deterministic synthetic data generator (seed=42) for SkillOrbit."""

from __future__ import annotations

import random
import sqlite3
from datetime import date, timedelta

from app.catalog import ROLE_SKILLS, ROLES, SKILL_PREREQUISITES, SKILLS
from app.resources_catalog import CURATED_RESOURCES

FIRST_NAMES = [
    "Aarav", "Aditi", "Akshay", "Ananya", "Arjun", "Bhavna", "Chirag", "Deepika",
    "Dev", "Divya", "Esha", "Farhan", "Gaurav", "Harini", "Ishaan", "Jhanvi",
    "Kabir", "Kalyani", "Karthik", "Kavya", "Krishna", "Lavanya", "Manav", "Meera",
    "Mihir", "Nandini", "Nikhil", "Nisha", "Omkar", "Pallavi", "Pranav", "Priya",
    "Rahul", "Rhea", "Rohan", "Roshni", "Sahil", "Sanya", "Siddharth", "Sneha",
    "Tanvi", "Tarun", "Uday", "Vaishnavi", "Varun", "Vedant", "Vidya", "Vikram",
    "Yash", "Zoya",
]

LAST_NAMES = [
    "Agarwal", "Bhat", "Chatterjee", "Chopra", "Desai", "Gupta", "Iyer", "Jain",
    "Joshi", "Kapoor", "Kulkarni", "Malhotra", "Mehta", "Menon", "Mishra", "Nair",
    "Patel", "Pillai", "Rao", "Reddy", "Sen", "Sharma", "Singh", "Subramanian",
    "Verma",
]

PROGRAMS = [
    "B.Tech Computer Science",
    "B.Tech Data Science & AI",
    "M.Sc Applied Computing",
    "B.S. Software Engineering",
]


def seed_database(conn: sqlite3.Connection, seed: int = 42, force: bool = False) -> dict[str, int]:
    """Populate SQLite with deterministic synthetic data (300 students, 40 skills, 8 roles, 6 months)."""
    existing = conn.execute("SELECT COUNT(*) AS cnt FROM students").fetchone()["cnt"]
    if existing > 0 and not force:
        # Keep the resource list current in databases seeded by an earlier version.
        with conn:
            conn.executemany(
                """
                INSERT INTO resources (id, skill_id, title, url, level, hours)
                VALUES (:id, :skill_id, :title, :url, :level, :hours)
                ON CONFLICT(id) DO UPDATE SET
                    title = excluded.title, url = excluded.url, level = excluded.level, hours = excluded.hours
                """,
                CURATED_RESOURCES,
            )
        return {
            "students": existing,
            "skills": conn.execute("SELECT COUNT(*) FROM skills").fetchone()[0],
            "roles": conn.execute("SELECT COUNT(*) FROM roles").fetchone()[0],
            "resources": conn.execute("SELECT COUNT(*) FROM resources").fetchone()[0],
        }

    if force:
        conn.executescript(
            """
            DELETE FROM practice_open;
            DELETE FROM practice;
            DELETE FROM self_reports;
            DELETE FROM courses_completed;
            DELETE FROM projects;
            DELETE FROM assessments;
            DELETE FROM resources;
            DELETE FROM role_skills;
            DELETE FROM roles;
            DELETE FROM skill_prerequisites;
            DELETE FROM skills;
            DELETE FROM students;
            PRAGMA user_version = 0;
            """
        )

    rng = random.Random(seed)

    # 1. Insert catalog: skills, prerequisites, roles, role_skills, verified resources
    conn.executemany(
        "INSERT INTO skills (id, name, category) VALUES (:id, :name, :category)",
        SKILLS,
    )
    conn.executemany(
        "INSERT INTO skill_prerequisites (skill_id, requires_skill_id) VALUES (?, ?)",
        SKILL_PREREQUISITES,
    )
    conn.executemany(
        "INSERT INTO roles (id, name, summary) VALUES (:id, :name, :summary)",
        ROLES,
    )
    conn.executemany(
        "INSERT INTO role_skills (role_id, skill_id, required_level, weight) VALUES (?, ?, ?, ?)",
        ROLE_SKILLS,
    )
    conn.executemany(
        "INSERT INTO resources (id, skill_id, title, url, level, hours) VALUES (:id, :skill_id, :title, :url, :level, :hours)",
        CURATED_RESOURCES,
    )

    role_ids = [r["id"] for r in ROLES]
    skill_ids = [s["id"] for s in SKILLS]
    role_skill_map: dict[str, list[str]] = {rid: [] for rid in role_ids}
    for rid, sid, _, _ in ROLE_SKILLS:
        role_skill_map[rid].append(sid)

    res_by_skill: dict[str, list[str]] = {}
    for res in CURATED_RESOURCES:
        res_by_skill.setdefault(str(res["skill_id"]), []).append(str(res["id"]))

    # Anchor 6-month timeline ending on a deterministic reference date
    end_date = date(2026, 12, 20)
    start_date = end_date - timedelta(days=180)

    students_rows: list[tuple[str, str, str, int, str]] = []
    assess_rows: list[tuple[str, str, float, str]] = []
    proj_rows: list[tuple[str, str, float, str]] = []
    course_rows: list[tuple[str, str, str, str | None]] = []

    used_names: set[str] = set()

    for idx in range(1, 301):
        stu_id = f"STU-{idx:04d}"

        # Ensure deterministic readable unique names
        for attempt in range(20):
            first = FIRST_NAMES[(idx + attempt * 7 + rng.randint(0, 11)) % len(FIRST_NAMES)]
            last = LAST_NAMES[(idx * 3 + attempt + rng.randint(0, 7)) % len(LAST_NAMES)]
            candidate = f"{first} {last}"
            if candidate not in used_names:
                used_names.add(candidate)
                name = candidate
                break
        else:
            name = f"{FIRST_NAMES[idx % len(FIRST_NAMES)]} {LAST_NAMES[idx % len(LAST_NAMES)]} {idx}"

        program = PROGRAMS[(idx - 1) % len(PROGRAMS)]
        semester = rng.choice([3, 4, 5, 6, 7, 8])
        target_role = role_ids[(idx - 1) % len(role_ids)]

        # Create realistic student archetypes so K-means and support flags have clear structure:
        # 0: High performer (~28%)
        # 1: Balanced steady (~36%)
        # 2: Declining recent scores (~12%)
        # 3: Large role gaps / early semester (~14%)
        # 4: Inactive (~10%)
        roll = rng.random()
        if idx == 1:
            # Demo primary student: balanced ML Engineer candidate with clear next steps
            archetype = "balanced"
            target_role = "ml_engineer"
            program = "B.Tech Data Science & AI"
            semester = 6
        elif roll < 0.28:
            archetype = "strong"
        elif roll < 0.64:
            archetype = "balanced"
        elif roll < 0.76:
            archetype = "falling"
        elif roll < 0.90:
            archetype = "large_gaps"
        else:
            archetype = "inactive"

        students_rows.append((stu_id, name, program, semester, target_role))

        target_skills = role_skill_map[target_role]
        # Give each student ~14-20 skills with evidence (biased toward target role + foundations)
        extra_pool = [s for s in skill_ids if s not in target_skills]
        num_extra = rng.randint(5, 10)
        covered_skills = list(target_skills) + rng.sample(extra_pool, num_extra)

        if archetype == "strong":
            base_mean = rng.uniform(76.0, 91.0)
        elif archetype == "balanced":
            base_mean = rng.uniform(58.0, 76.0)
        elif archetype == "falling":
            base_mean = rng.uniform(66.0, 78.0)
        elif archetype == "large_gaps":
            base_mean = rng.uniform(34.0, 50.0)
        else:  # inactive
            base_mean = rng.uniform(52.0, 68.0)

        max_day_offset = 125 if archetype == "inactive" else 180

        for s_idx, sk_id in enumerate(covered_skills):
            # Leave some skills intentionally sparse or missing in large_gaps/balanced so recommendations shine
            if archetype == "large_gaps" and sk_id in target_skills and s_idx % 2 == 0 and rng.random() < 0.55:
                continue
            if idx == 1 and sk_id in {"mlops", "nlp_llms", "deep_learning"}:
                # Keep a crisp, realistic set of gaps for the primary demo student
                if sk_id == "mlops":
                    continue
                if sk_id == "nlp_llms":
                    assess_rows.append((stu_id, sk_id, 41.0, (end_date - timedelta(days=18)).isoformat()))
                    continue

            skill_offset = rng.uniform(-12.0, 12.0)

            # Assessments (1-3 over the 6-month window)
            n_assess = rng.randint(1, 3) if archetype != "falling" else rng.randint(2, 3)
            for a_i in range(n_assess):
                if archetype == "falling":
                    # Older scores higher, recent 45-day scores noticeably lower
                    if a_i == 0:
                        day_off = rng.randint(20, 85)
                        score = base_mean + 10.0 + rng.uniform(-4.0, 6.0)
                    else:
                        day_off = rng.randint(135, 176)
                        score = base_mean - 18.0 + rng.uniform(-6.0, 4.0)
                else:
                    day_off = rng.randint(0, max_day_offset)
                    trend = (day_off / 180.0) * rng.uniform(0.0, 8.0)
                    score = base_mean + skill_offset + trend + rng.uniform(-8.0, 8.0)

                score = round(max(18.0, min(99.0, score)), 1)
                dt = (start_date + timedelta(days=day_off)).isoformat()
                assess_rows.append((stu_id, sk_id, score, dt))

            # Projects (~60% chance per covered skill; missing tests renormalization!)
            if rng.random() < 0.62:
                day_off = rng.randint(10, max_day_offset)
                proj_score = base_mean + skill_offset + rng.uniform(-8.0, 10.0)
                rating = round(max(1.2, min(5.0, proj_score / 20.0)), 2)
                dt = (start_date + timedelta(days=day_off)).isoformat()
                proj_rows.append((stu_id, sk_id, rating, dt))

            # Course completions (~45% chance for strong/balanced, lower for large_gaps)
            course_prob = 0.65 if archetype == "strong" else (0.42 if archetype == "balanced" else 0.22)
            if rng.random() < course_prob:
                day_off = rng.randint(5, max_day_offset)
                dt = (start_date + timedelta(days=day_off)).isoformat()
                res_list = res_by_skill.get(sk_id, [])
                res_id = res_list[0] if res_list else None
                course_rows.append((stu_id, sk_id, dt, res_id))

    conn.executemany(
        "INSERT INTO students (id, name, program, semester, target_role) VALUES (?, ?, ?, ?, ?)",
        students_rows,
    )
    conn.executemany(
        "INSERT INTO assessments (student_id, skill_id, score, date) VALUES (?, ?, ?, ?)",
        assess_rows,
    )
    conn.executemany(
        "INSERT INTO projects (student_id, skill_id, rating, date) VALUES (?, ?, ?, ?)",
        proj_rows,
    )
    conn.executemany(
        "INSERT INTO courses_completed (student_id, skill_id, date, resource_id) VALUES (?, ?, ?, ?)",
        course_rows,
    )
    conn.commit()

    return {
        "students": len(students_rows),
        "skills": len(SKILLS),
        "roles": len(ROLES),
        "resources": len(CURATED_RESOURCES),
        "assessments": len(assess_rows),
        "projects": len(proj_rows),
        "courses_completed": len(course_rows),
    }


DEMO_DATA_VERSION = 1


def widen_demo_data(conn: sqlite3.Connection) -> int:
    """Give the synthetic students marks in most skills outside their target role as well.

    Runs once per database and only adds rows. Skills the target role needs, and everything those
    build on, are left alone, so nobody's gaps or learning path change.
    """
    if conn.execute("PRAGMA user_version").fetchone()[0] >= DEMO_DATA_VERSION:
        return 0
    needs: dict[str, set[str]] = {}
    for skill, required in conn.execute("SELECT skill_id, requires_skill_id FROM skill_prerequisites"):
        needs.setdefault(skill, set()).add(required)
    protected: dict[str, set[str]] = {}
    for role, skill in conn.execute("SELECT role_id, skill_id FROM role_skills"):
        stack = [skill]
        while stack:
            current = stack.pop()
            if current not in protected.setdefault(role, set()):
                protected[role].add(current)
                stack.extend(needs.get(current, ()))
    skills = [r[0] for r in conn.execute("SELECT id FROM skills ORDER BY rowid")]

    assessments, projects = [], []
    for sid, role in conn.execute("SELECT id, target_role FROM students WHERE id GLOB 'STU-0[0-3][0-9][0-9]'").fetchall():
        rng = random.Random(f"widen-{sid}")
        own = [
            (date.fromisoformat(d), score)
            for d, score in conn.execute("SELECT date, score FROM assessments WHERE student_id = ? ORDER BY date", (sid,))
        ]
        if not own:
            continue
        covered = {
            r[0]
            for table in ("assessments", "projects", "courses_completed", "self_reports")
            for r in conn.execute(f"SELECT skill_id FROM {table} WHERE student_id = ?", (sid,))
        }
        for skill in skills:
            if skill in covered or skill in protected.get(role, ()) or rng.random() < 0.12:
                continue
            offset = rng.uniform(-14.0, 6.0)
            for _ in range(rng.randint(1, 2)):
                # Dated beside a real mark and close to that period's level, so trends and gaps in activity stay true.
                when, _score = rng.choice(own)
                nearby = [s for d, s in own if abs((d - when).days) <= 25]
                score = sum(nearby) / len(nearby) + offset + rng.uniform(-4.0, 4.0)
                assessments.append((sid, skill, round(max(18.0, min(97.0, score)), 1), when.isoformat()))
            if rng.random() < 0.3:
                rating = max(1.2, min(5.0, (score + rng.uniform(-6.0, 8.0)) / 20.0))
                projects.append((sid, skill, round(rating, 2), when.isoformat()))
    with conn:
        conn.executemany("INSERT INTO assessments (student_id, skill_id, score, date) VALUES (?, ?, ?, ?)", assessments)
        conn.executemany("INSERT INTO projects (student_id, skill_id, rating, date) VALUES (?, ?, ?, ?)", projects)
        conn.execute(f"PRAGMA user_version = {DEMO_DATA_VERSION}")
    return len(assessments) + len(projects)

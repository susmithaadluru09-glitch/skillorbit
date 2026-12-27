"""Unit tests for the SkillOrbit intelligence engine and seeded dataset."""

from __future__ import annotations

import sqlite3
from datetime import date

import pytest

from app.db import init_schema
from app.engine import (
    compute_faculty_analytics,
    compute_learning_path,
    compute_role_matches,
    compute_skill_proficiency,
    compute_student_skill_profile,
    compute_weekly_study_planner,
    load_catalog_maps,
    simulate_what_if,
)
from app.seed import seed_database


@pytest.fixture()
def seeded_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    init_schema(conn)
    seed_database(conn, seed=42, force=True)
    yield conn
    conn.close()


def test_proficiency_empty_and_missing_sources() -> None:
    ref = date(2026, 12, 20)

    # Empty data -> 0.0, None confidence
    empty = compute_skill_proficiency([], [], [], ref)
    assert empty["proficiency"] == 0.0
    assert empty["confidence"] == "None"
    assert empty["sources_present"] == []

    # Only assessment present -> weight renormalizes to 1.0, Low confidence
    only_assess = compute_skill_proficiency([(80.0, "2026-12-20")], [], [], ref)
    assert only_assess["proficiency"] == 80.0
    assert only_assess["confidence"] == "Low"
    assert only_assess["weights_used"] == {"assessments": 1.0}

    # Assessment (0.5) + Project (0.3) -> renormalized 0.625 / 0.375, Medium confidence
    two_sources = compute_skill_proficiency(
        [(80.0, "2026-12-20")],
        [(4.0, "2026-12-20")],  # 4.0 * 20 = 80.0
        [],
        ref,
    )
    assert two_sources["proficiency"] == 80.0
    assert two_sources["confidence"] == "Medium"
    assert two_sources["weights_used"] == {"assessments": 0.625, "projects": 0.375}

    # All 3 sources present -> High confidence
    all_three = compute_skill_proficiency(
        [(80.0, "2026-12-20")],
        [(3.0, "2026-12-20")],  # 60.0
        ["2026-12-20"],          # 92.0
        ref,
    )
    # 0.5*80 + 0.3*60 + 0.2*92 = 40 + 18 + 18.4 = 76.4
    assert all_three["proficiency"] == 76.4
    assert all_three["confidence"] == "High"


def test_recency_weighting_prefers_recent_scores() -> None:
    ref = date(2026, 12, 20)
    improving = compute_skill_proficiency(
        [(40.0, "2026-07-01"), (90.0, "2026-12-19")],
        [],
        [],
        ref,
    )
    declining = compute_skill_proficiency(
        [(90.0, "2026-07-01"), (40.0, "2026-12-19")],
        [],
        [],
        ref,
    )
    assert improving["proficiency"] > 75.0
    assert declining["proficiency"] < 55.0
    assert improving["proficiency"] > declining["proficiency"]


def test_seeded_counts_and_dag_is_acyclic(seeded_conn: sqlite3.Connection) -> None:
    assert seeded_conn.execute("SELECT COUNT(*) FROM students").fetchone()[0] == 300
    assert seeded_conn.execute("SELECT COUNT(*) FROM skills").fetchone()[0] == 40
    assert seeded_conn.execute("SELECT COUNT(*) FROM roles").fetchone()[0] == 8
    assert seeded_conn.execute("SELECT COUNT(*) FROM resources").fetchone()[0] >= 80

    catalog = load_catalog_maps(seeded_conn)
    # Verify no prerequisite cycle exists across all 40 skills
    prereqs = catalog["prereqs_by_skill"]
    visiting: set[str] = set()
    visited: set[str] = set()

    def dfs(node: str) -> None:
        assert node not in visiting, f"Cycle detected at {node}"
        if node in visited:
            return
        visiting.add(node)
        for pre in prereqs.get(node, []):
            dfs(pre)
        visiting.remove(node)
        visited.add(node)

    for sk in catalog["skills"]:
        dfs(sk["id"])


def test_topological_order_never_places_prerequisite_after_dependent(seeded_conn: sqlite3.Connection) -> None:
    catalog = load_catalog_maps(seeded_conn)
    prereqs = catalog["prereqs_by_skill"]

    # Check on a completely empty student across every single role
    seeded_conn.execute(
        "INSERT INTO students (id, name, program, semester, target_role) VALUES ('EMPTY-1', 'Empty Student', 'B.Tech CS', 1, 'ml_engineer')"
    )
    empty_profile = compute_student_skill_profile(seeded_conn, "EMPTY-1", catalog)

    for role in catalog["roles"]:
        path = compute_learning_path(empty_profile, role["id"], catalog)
        assert len(path) > 0
        position = {item["skill_id"]: idx for idx, item in enumerate(path)}
        for item in path:
            sid = item["skill_id"]
            for pre in prereqs.get(sid, []):
                if pre in position:
                    assert position[pre] < position[sid], (
                        f"Role {role['id']}: prerequisite {pre} appeared after {sid}"
                    )


def test_topological_order_across_all_300_students_and_8_roles(seeded_conn: sqlite3.Connection) -> None:
    catalog = load_catalog_maps(seeded_conn)
    prereqs = catalog["prereqs_by_skill"]
    student_ids = [r[0] for r in seeded_conn.execute("SELECT id FROM students ORDER BY id").fetchall()]
    assert len(student_ids) == 300
    assert len(catalog["roles"]) == 8

    checked_paths = 0
    for sid in student_ids:
        profile = compute_student_skill_profile(seeded_conn, sid, catalog)
        for role in catalog["roles"]:
            path = compute_learning_path(profile, role["id"], catalog)
            checked_paths += 1
            position = {item["skill_id"]: idx for idx, item in enumerate(path)}
            for item in path:
                skill_id = item["skill_id"]
                for pre in prereqs.get(skill_id, []):
                    if pre in position:
                        assert position[pre] < position[skill_id], (
                            f"Student {sid} role {role['id']}: prerequisite {pre} appeared after {skill_id}"
                        )
    assert checked_paths == 2400


def test_role_match_and_mark_complete_updates_scores(seeded_conn: sqlite3.Connection) -> None:
    catalog = load_catalog_maps(seeded_conn)
    before_profile = compute_student_skill_profile(seeded_conn, "STU-0001", catalog)
    before_matches = compute_role_matches(before_profile, catalog)
    before_ml = next(m for m in before_matches if m["role_id"] == "ml_engineer")
    before_path = compute_learning_path(before_profile, "ml_engineer", catalog)
    assert len(before_path) > 0

    first_step = before_path[0]
    target_skill = first_step["skill_id"]
    before_skill_prof = before_profile[target_skill]["proficiency"]

    # Simulate marking the recommended course complete
    seeded_conn.execute(
        "INSERT INTO courses_completed (student_id, skill_id, date, resource_id) VALUES (?, ?, ?, ?)",
        ("STU-0001", target_skill, "2026-12-20", first_step["resource_id"]),
    )
    seeded_conn.commit()

    after_profile = compute_student_skill_profile(seeded_conn, "STU-0001", catalog)
    after_matches = compute_role_matches(after_profile, catalog)
    after_ml = next(m for m in after_matches if m["role_id"] == "ml_engineer")

    assert after_profile[target_skill]["proficiency"] >= before_skill_prof
    assert after_ml["match_pct"] >= before_ml["match_pct"]


def test_faculty_clusters_and_support_flags(seeded_conn: sqlite3.Connection) -> None:
    analytics = compute_faculty_analytics(seeded_conn)
    assert analytics["total_students"] == 300
    assert len(analytics["clusters"]) == 5
    assert sum(c["student_count"] for c in analytics["clusters"]) == 300
    assert analytics["flagged_count"] > 0
    for flagged in analytics["students_needing_support"]:
        assert len(flagged["flags"]) >= 1
        assert all("rule" in f and "detail" in f for f in flagged["flags"])


def test_faculty_analytics_empty_cohort() -> None:
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    init_schema(conn)
    analytics = compute_faculty_analytics(conn)
    assert analytics["total_students"] == 0
    assert analytics["clusters"] == []
    assert analytics["students_needing_support"] == []
    conn.close()


def test_what_if_simulator_does_not_mutate_db_and_lifts_match(seeded_conn: sqlite3.Connection) -> None:
    catalog = load_catalog_maps(seeded_conn)
    profile = compute_student_skill_profile(seeded_conn, "STU-0001", catalog)
    base_matches = compute_role_matches(profile, catalog)
    base_ml = next(m for m in base_matches if m["role_id"] == "ml_engineer")
    gaps = base_ml["missing_skills"][:2]
    assert len(gaps) >= 1

    sim = simulate_what_if(
        profile=profile,
        simulated_skills=[{"skill_id": g["skill_id"], "proficiency": 95.0} for g in gaps],
        active_role="ml_engineer",
        catalog=catalog,
    )
    assert sim["baseline_match"] == base_ml["match_pct"]
    assert sim["simulated_match"] > sim["baseline_match"]
    assert sim["match_delta"] > 0

    # Persistent profile must remain completely unchanged
    profile_after = compute_student_skill_profile(seeded_conn, "STU-0001", catalog)
    assert profile_after[gaps[0]["skill_id"]]["proficiency"] == profile[gaps[0]["skill_id"]]["proficiency"]


def test_weekly_study_planner_preserves_order_and_hours(seeded_conn: sqlite3.Connection) -> None:
    catalog = load_catalog_maps(seeded_conn)
    profile = compute_student_skill_profile(seeded_conn, "STU-0001", catalog)
    path = compute_learning_path(profile, "ml_engineer", catalog)
    plan_slow = compute_weekly_study_planner(path, hours_per_week=5.0)
    plan_fast = compute_weekly_study_planner(path, hours_per_week=15.0)

    assert plan_slow["total_weeks"] >= plan_fast["total_weeks"]
    assert abs(plan_slow["total_hours"] - sum(s["estimated_hours"] for s in path)) < 0.2
    for wk in plan_slow["weeks"]:
        assert wk["allocated_hours"] <= 5.01

    # Step numbers must be monotonically non-decreasing across weeks
    seen_steps = [item["step"] for wk in plan_slow["weeks"] for item in wk["items"]]
    assert seen_steps == sorted(seen_steps)

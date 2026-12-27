"""Real intelligence engine for SkillOrbit: proficiency, gaps, role matching, topological learning paths, K-means clusters, and rule-based support flags."""

from __future__ import annotations

import heapq
import sqlite3
from collections import defaultdict
from datetime import date
from functools import lru_cache
from typing import Any

import numpy as np
from sklearn.cluster import KMeans

WEIGHT_ASSESSMENT = 0.50
WEIGHT_PROJECT = 0.30
WEIGHT_COURSE = 0.20
RECENCY_HALF_LIFE_DAYS = 60.0

LEVEL_TARGET_SCORE = {
    "Beginner": 35.0,
    "Intermediate": 65.0,
    "Advanced": 85.0,
}


@lru_cache(maxsize=4096)
def _parse_date(value: str) -> date:
    return date.fromisoformat(value[:10])


def _recency_weighted_mean(items: list[tuple[float, str]], reference_date: date) -> float | None:
    if not items:
        return None
    weighted_sum = 0.0
    total_w = 0.0
    for score, dt_str in items:
        # A record dated after the snapshot simply weighs more, so ordering by recency always holds.
        days_ago = (reference_date - _parse_date(dt_str)).days
        w = 0.5 ** (days_ago / RECENCY_HALF_LIFE_DAYS)
        weighted_sum += score * w
        total_w += w
    return weighted_sum / total_w if total_w > 0 else None


def _normalize_project_rating(rating: float) -> float:
    """Support both 1-5 star ratings and 0-100 ratings cleanly."""
    if rating <= 5.0:
        return max(0.0, min(100.0, rating * 20.0))
    return max(0.0, min(100.0, rating))


def compute_skill_proficiency(
    assessments: list[tuple[float, str]],
    projects: list[tuple[float, str]],
    courses: list[str],
    reference_date: date,
    self_report: float | None = None,
) -> dict[str, Any]:
    """Compute 0-100 proficiency with recency weighting and renormalized weights when sources are missing.

    A self-reported level is only used when nothing has been measured, and never changes a measured score.
    """
    assess_mean = _recency_weighted_mean(assessments, reference_date)
    proj_items = [(_normalize_project_rating(r), d) for r, d in projects]
    proj_mean = _recency_weighted_mean(proj_items, reference_date)

    course_mean: float | None = None
    if courses:
        # Completing 1 course establishes solid baseline (92); additional courses lift toward 100, weighted by recency
        course_items = [(min(100.0, 92.0 + 4.0 * min(2, idx)), dt) for idx, dt in enumerate(sorted(courses))]
        course_mean = _recency_weighted_mean(course_items, reference_date)

    active_sources: list[tuple[str, float, float]] = []
    if assess_mean is not None:
        active_sources.append(("assessments", WEIGHT_ASSESSMENT, assess_mean))
    if proj_mean is not None:
        active_sources.append(("projects", WEIGHT_PROJECT, proj_mean))
    if course_mean is not None:
        active_sources.append(("courses", WEIGHT_COURSE, course_mean))

    if not active_sources and self_report is not None:
        return {
            "proficiency": round(max(0.0, min(100.0, self_report)), 1),
            "has_data": True,
            "confidence": "Low",
            "sources_present": ["self-reported"],
            "weights_used": {"self-reported": 1.0},
            "assessment_avg": None,
            "project_avg": None,
            "course_avg": None,
            "evidence_count": 1,
        }

    if not active_sources:
        return {
            "proficiency": 0.0,
            "has_data": False,
            "confidence": "None",
            "sources_present": [],
            "weights_used": {},
            "assessment_avg": None,
            "project_avg": None,
            "course_avg": None,
            "evidence_count": 0,
        }

    total_weight = sum(w for _, w, _ in active_sources)
    proficiency = sum((w / total_weight) * val for _, w, val in active_sources)
    proficiency = round(max(0.0, min(100.0, proficiency)), 1)

    evidence_count = len(assessments) + len(projects) + len(courses)
    if len(active_sources) == 3 and evidence_count >= 3:
        confidence = "High"
    elif len(active_sources) >= 2:
        confidence = "Medium"
    else:
        confidence = "Low"

    return {
        "proficiency": proficiency,
        "has_data": True,
        "confidence": confidence,
        "sources_present": [name for name, _, _ in active_sources],
        "weights_used": {name: round(w / total_weight, 3) for name, w, _ in active_sources},
        "assessment_avg": round(assess_mean, 1) if assess_mean is not None else None,
        "project_avg": round(proj_mean, 1) if proj_mean is not None else None,
        "course_avg": round(course_mean, 1) if course_mean is not None else None,
        "evidence_count": evidence_count,
    }


def load_catalog_maps(conn: sqlite3.Connection) -> dict[str, Any]:
    skills = [dict(r) for r in conn.execute("SELECT id, name, category FROM skills ORDER BY category, name")]
    skill_by_id = {s["id"]: s for s in skills}

    prereqs_by_skill: dict[str, list[str]] = defaultdict(list)
    dependents_by_skill: dict[str, list[str]] = defaultdict(list)
    for row in conn.execute("SELECT skill_id, requires_skill_id FROM skill_prerequisites"):
        prereqs_by_skill[row["skill_id"]].append(row["requires_skill_id"])
        dependents_by_skill[row["requires_skill_id"]].append(row["skill_id"])

    roles = [dict(r) for r in conn.execute("SELECT id, name, summary FROM roles ORDER BY name")]
    role_by_id = {r["id"]: r for r in roles}

    role_reqs: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in conn.execute(
        "SELECT role_id, skill_id, required_level, weight FROM role_skills ORDER BY weight DESC"
    ):
        role_reqs[row["role_id"]].append(dict(row))

    resources_by_skill: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in conn.execute("SELECT id, skill_id, title, url, level, hours FROM resources ORDER BY hours ASC"):
        resources_by_skill[row["skill_id"]].append(dict(row))

    return {
        "skills": skills,
        "skill_by_id": skill_by_id,
        "prereqs_by_skill": dict(prereqs_by_skill),
        "dependents_by_skill": dict(dependents_by_skill),
        "ancestors_by_skill": {s["id"]: _all_ancestors(s["id"], prereqs_by_skill) for s in skills},
        "roles": roles,
        "role_by_id": role_by_id,
        "role_reqs": dict(role_reqs),
        "resources_by_skill": dict(resources_by_skill),
    }


def get_reference_date(conn: sqlite3.Connection) -> date:
    """Snapshot date for the cohort: the latest activity date once the newest 2% of students are set aside.

    Taking the single newest record would let one late entry make everybody else look inactive.
    """
    last_dates = [
        r["last_dt"]
        for r in conn.execute(
            """
            SELECT MAX(date) AS last_dt FROM (
                SELECT student_id, date FROM assessments
                UNION ALL
                SELECT student_id, date FROM projects
                UNION ALL
                SELECT student_id, date FROM courses_completed
            )
            GROUP BY student_id
            ORDER BY last_dt DESC
            """
        )
    ]
    if not last_dates:
        return date.today()
    return _parse_date(last_dates[int(len(last_dates) * 0.02)])


def load_completion_state(conn: sqlite3.Connection, student_id: str) -> tuple[set[str], set[str]]:
    """Return (completed resource ids, skills finished on the path that have not been assessed since)."""
    completed: set[str] = set()
    markers: dict[str, int] = {}
    for r in conn.execute(
        "SELECT skill_id, resource_id, path_marker FROM courses_completed WHERE student_id = ?", (student_id,)
    ):
        if r["resource_id"]:
            completed.add(r["resource_id"])
        if r["path_marker"] is not None:
            markers[r["skill_id"]] = max(markers.get(r["skill_id"], 0), int(r["path_marker"]))

    awaiting: set[str] = set()
    for skill_id, marker in markers.items():
        newer = conn.execute(
            "SELECT 1 FROM assessments WHERE student_id = ? AND skill_id = ? AND id > ? LIMIT 1",
            (student_id, skill_id, marker),
        ).fetchone()
        if newer is None:
            awaiting.add(skill_id)
    return completed, awaiting


def compute_student_skill_profile(
    conn: sqlite3.Connection,
    student_id: str,
    catalog: dict[str, Any] | None = None,
    reference_date: date | None = None,
) -> dict[str, dict[str, Any]]:
    cat = catalog or load_catalog_maps(conn)
    ref_date = reference_date or get_reference_date(conn)

    assess_map: dict[str, list[tuple[float, str]]] = defaultdict(list)
    for r in conn.execute(
        "SELECT skill_id, score, date FROM assessments WHERE student_id = ?", (student_id,)
    ):
        assess_map[r["skill_id"]].append((float(r["score"]), r["date"]))

    proj_map: dict[str, list[tuple[float, str]]] = defaultdict(list)
    for r in conn.execute(
        "SELECT skill_id, rating, date FROM projects WHERE student_id = ?", (student_id,)
    ):
        proj_map[r["skill_id"]].append((float(r["rating"]), r["date"]))

    course_map: dict[str, list[str]] = defaultdict(list)
    for r in conn.execute(
        "SELECT skill_id, date FROM courses_completed WHERE student_id = ?", (student_id,)
    ):
        course_map[r["skill_id"]].append(r["date"])

    self_map = {
        r["skill_id"]: float(r["level"])
        for r in conn.execute("SELECT skill_id, level FROM self_reports WHERE student_id = ?", (student_id,))
    }

    profile: dict[str, dict[str, Any]] = {}
    for skill in cat["skills"]:
        sid = skill["id"]
        calc = compute_skill_proficiency(
            assess_map.get(sid, []),
            proj_map.get(sid, []),
            course_map.get(sid, []),
            ref_date,
            self_map.get(sid),
        )
        profile[sid] = {
            "skill_id": sid,
            "skill_name": skill["name"],
            "category": skill["category"],
            **calc,
        }
    return profile


def compute_single_role_match(
    profile: dict[str, dict[str, Any]],
    role: dict[str, Any],
    reqs: list[dict[str, Any]],
    skill_by_id: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    if not reqs:
        return {
            "role_id": role["id"],
            "role_name": role["name"],
            "summary": role["summary"],
            "match_pct": 0.0,
            "missing_skills": [],
            "met_skills": [],
            "total_weighted_gap": 0.0,
        }

    total_weight = sum(max(0.0, float(r["weight"])) for r in reqs)
    weighted_cov = 0.0
    missing: list[dict[str, Any]] = []
    met: list[dict[str, Any]] = []
    total_w_gap = 0.0

    for req in reqs:
        sid = req["skill_id"]
        required = float(req["required_level"])
        weight = max(0.0, float(req["weight"]))
        prof = profile.get(sid, {}).get("proficiency", 0.0)
        ratio = min(prof / required, 1.0) if required > 0 else 1.0
        weighted_cov += weight * ratio

        raw_gap = max(0.0, required - prof)
        weighted_gap = raw_gap * weight
        total_w_gap += weighted_gap

        entry = {
            "skill_id": sid,
            "skill_name": skill_by_id[sid]["name"],
            "category": skill_by_id[sid]["category"],
            "proficiency": prof,
            "required_level": required,
            "weight": weight,
            "gap": round(raw_gap, 1),
            "weighted_gap": round(weighted_gap, 1),
            "confidence": profile.get(sid, {}).get("confidence", "None"),
        }
        if raw_gap > 0:
            missing.append(entry)
        else:
            met.append(entry)

    match_pct = round((weighted_cov / total_weight) * 100.0, 1) if total_weight > 0 else 0.0
    missing.sort(key=lambda x: x["weighted_gap"], reverse=True)
    met.sort(key=lambda x: x["proficiency"], reverse=True)

    return {
        "role_id": role["id"],
        "role_name": role["name"],
        "summary": role["summary"],
        "match_pct": match_pct,
        "missing_skills": missing,
        "met_skills": met,
        "total_weighted_gap": round(total_w_gap, 1),
    }


def compute_role_matches(
    profile: dict[str, dict[str, Any]],
    catalog: dict[str, Any],
) -> list[dict[str, Any]]:
    skill_by_id = catalog["skill_by_id"]
    matches = [
        compute_single_role_match(
            profile,
            role,
            catalog["role_reqs"].get(role["id"], []),
            skill_by_id,
        )
        for role in catalog["roles"]
    ]
    matches.sort(key=lambda m: m["match_pct"], reverse=True)
    return matches


def _collect_prerequisite_closure(
    seed_skills: list[str],
    prereqs_by_skill: dict[str, list[str]],
    profile: dict[str, dict[str, Any]],
    required_map: dict[str, float],
) -> set[str]:
    """Include target gap skills plus any unmastered transitive prerequisites so ordering is complete."""
    selected: set[str] = set(seed_skills)
    stack = list(seed_skills)
    while stack:
        curr = stack.pop()
        for pre in prereqs_by_skill.get(curr, []):
            pre_prof = profile.get(pre, {}).get("proficiency", 0.0)
            pre_target = required_map.get(pre, 65.0)
            if pre_prof < pre_target and pre not in selected:
                selected.add(pre)
                stack.append(pre)
    return selected


def _explain_recommendation(
    skill_name: str,
    proficiency: float,
    has_data: bool,
    required_level: float,
    gap: float,
    weight: float,
    prereq_names: list[str],
    unmet_prereq_names: list[str],
    resource: dict[str, Any],
    is_prereq_bridge: bool,
) -> str:
    if not has_data:
        base = (
            f"No recorded assessments, projects, or courses yet for {skill_name} "
            f"(target {required_level:.0f}/100, weight {weight:.1f}x)."
        )
    elif is_prereq_bridge and gap <= 0:
        base = (
            f"Recommended as an unlocked prerequisite: {skill_name} is at {proficiency:.0f}/100 "
            f"and supports downstream target skills."
        )
    else:
        importance_label = "a core" if weight >= 1.4 else ("an important" if weight >= 1.1 else "a supporting")
        base = (
            f"Your {skill_name} proficiency is {proficiency:.0f}/100 against a target of "
            f"{required_level:.0f} ({gap:.0f}-point gap on {importance_label} skill, weight {weight:.1f}x)."
        )

    if prereq_names:
        if not unmet_prereq_names:
            prereq_note = f" All prerequisites ({', '.join(prereq_names)}) are met."
        else:
            prereq_note = f" Scheduled after {', '.join(unmet_prereq_names)} so foundational concepts come first."
    else:
        prereq_note = " No prior prerequisites block this step."

    fit_note = f" Matched with '{resource['title']}' ({resource['level']}, {resource['hours']:.1f}h)."
    return base + prereq_note + fit_note


def _all_ancestors(skill_id: str, prereqs_by_skill: dict[str, list[str]]) -> set[str]:
    """Every direct and indirect prerequisite of a skill."""
    seen: set[str] = set()
    stack = list(prereqs_by_skill.get(skill_id, []))
    while stack:
        cur = stack.pop()
        if cur not in seen:
            seen.add(cur)
            stack.extend(prereqs_by_skill.get(cur, []))
    return seen


def compute_learning_path(
    profile: dict[str, dict[str, Any]],
    role_id: str,
    catalog: dict[str, Any],
    completed_resource_ids: set[str] | None = None,
    awaiting_skill_ids: set[str] | None = None,
) -> list[dict[str, Any]]:
    """Score gaps + resources and order strictly with Kahn's topological sort on the prerequisite DAG.

    Skills in awaiting_skill_ids were finished on the path and need a new assessment, not another course.
    """
    completed_ids = completed_resource_ids or set()
    reqs = catalog["role_reqs"].get(role_id, [])
    req_by_skill = {r["skill_id"]: r for r in reqs}
    required_map = {r["skill_id"]: float(r["required_level"]) for r in reqs}
    prereqs_by_skill = catalog["prereqs_by_skill"]
    skill_by_id = catalog["skill_by_id"]

    gap_seeds = [
        r["skill_id"]
        for r in reqs
        if float(r["required_level"]) - profile.get(r["skill_id"], {}).get("proficiency", 0.0) > 0
    ]
    if not gap_seeds:
        return []

    selected_skills = _collect_prerequisite_closure(gap_seeds, prereqs_by_skill, profile, required_map)
    selected_skills -= awaiting_skill_ids or set()

    # Score each selected skill and pick its best-fit resource
    skill_scores: dict[str, float] = {}
    chosen_resource: dict[str, dict[str, Any]] = {}

    for sid in selected_skills:
        prof = profile.get(sid, {}).get("proficiency", 0.0)
        req_info = req_by_skill.get(sid)
        required = float(req_info["required_level"]) if req_info else 65.0
        weight = float(req_info["weight"]) if req_info else 1.0
        gap = max(0.0, required - prof)

        prereqs = prereqs_by_skill.get(sid, [])
        if prereqs:
            met_count = sum(
                1 for p in prereqs if profile.get(p, {}).get("proficiency", 0.0) >= required_map.get(p, 60.0) * 0.75
            )
            prereq_readiness = met_count / len(prereqs)
        else:
            prereq_readiness = 1.0

        candidates = catalog["resources_by_skill"].get(sid, [])
        available = [c for c in candidates if c["id"] not in completed_ids] or candidates
        if not available:
            continue

        best_res = None
        best_res_score = -1.0
        for res in available:
            target_level = LEVEL_TARGET_SCORE.get(res["level"], 60.0)
            difficulty_fit = max(0.2, 1.0 - abs(target_level - (prof + 15.0)) / 100.0)
            combined = (
                (gap * weight) * 0.6
                + difficulty_fit * 25.0
                + prereq_readiness * 15.0
            )
            if combined > best_res_score:
                best_res_score = combined
                best_res = res

        if best_res is not None:
            chosen_resource[sid] = best_res
            skill_scores[sid] = best_res_score

    # Kahn's topological sort on induced subgraph of chosen skills
    active_nodes = set(chosen_resource.keys())
    in_degree: dict[str, int] = {sid: 0 for sid in active_nodes}
    adj: dict[str, list[str]] = defaultdict(list)

    for sid in active_nodes:
        # Indirect prerequisites count too: a mastered skill in between must not hide the dependency.
        for pre in catalog["ancestors_by_skill"][sid]:
            if pre in active_nodes:
                adj[pre].append(sid)
                in_degree[sid] += 1

    # Max-heap by skill priority score (use negative score for heapq min-heap)
    heap: list[tuple[float, str]] = [(-skill_scores[sid], sid) for sid, deg in in_degree.items() if deg == 0]
    heapq.heapify(heap)

    ordered_ids: list[str] = []
    while heap:
        _, curr = heapq.heappop(heap)
        ordered_ids.append(curr)
        for nxt in adj.get(curr, []):
            in_degree[nxt] -= 1
            if in_degree[nxt] == 0:
                heapq.heappush(heap, (-skill_scores[nxt], nxt))

    # Defensive fallback if external input ever introduced a cycle
    if len(ordered_ids) < len(active_nodes):
        remaining = sorted(active_nodes - set(ordered_ids), key=lambda s: skill_scores[s], reverse=True)
        ordered_ids.extend(remaining)

    path_items: list[dict[str, Any]] = []
    for step_idx, sid in enumerate(ordered_ids, start=1):
        prof = profile.get(sid, {}).get("proficiency", 0.0)
        req_info = req_by_skill.get(sid)
        required = float(req_info["required_level"]) if req_info else 65.0
        weight = float(req_info["weight"]) if req_info else 1.0
        gap = max(0.0, round(required - prof, 1))
        res = chosen_resource[sid]

        prereq_ids = prereqs_by_skill.get(sid, [])
        prereq_names = [skill_by_id[p]["name"] for p in prereq_ids if p in skill_by_id]
        unmet_prereq_names = [
            skill_by_id[p]["name"]
            for p in prereq_ids
            if p in active_nodes and p in skill_by_id
        ]

        has_data = bool(profile.get(sid, {}).get("has_data", prof > 0))
        path_items.append(
            {
                "step": step_idx,
                "skill_id": sid,
                "skill_name": skill_by_id[sid]["name"],
                "category": skill_by_id[sid]["category"],
                "current_proficiency": prof if has_data else None,
                "has_data": has_data,
                "required_level": required,
                "gap": gap,
                "importance_weight": weight,
                "priority_score": round(skill_scores[sid], 2),
                "prerequisites": prereq_ids,
                "prerequisite_names": prereq_names,
                "resource_id": res["id"],
                "resource_title": res["title"],
                "resource_url": res["url"],
                "resource_level": res["level"],
                "estimated_hours": res["hours"],
                "reason": _explain_recommendation(
                    skill_name=skill_by_id[sid]["name"],
                    proficiency=prof,
                    has_data=has_data,
                    required_level=required,
                    gap=gap,
                    weight=weight,
                    prereq_names=prereq_names,
                    unmet_prereq_names=unmet_prereq_names,
                    resource=res,
                    is_prereq_bridge=(req_info is None),
                ),
            }
        )

    return path_items


def compute_progress_over_time(conn: sqlite3.Connection, student_id: str) -> list[dict[str, Any]]:
    """Compute monthly snapshots over the student's timeline from real assessments and projects."""
    rows = conn.execute(
        """
        SELECT substr(date, 1, 7) AS month, AVG(score) AS avg_score, COUNT(*) AS count
        FROM assessments
        WHERE student_id = ?
        GROUP BY substr(date, 1, 7)
        ORDER BY month ASC
        """,
        (student_id,),
    ).fetchall()

    proj_rows = conn.execute(
        """
        SELECT substr(date, 1, 7) AS month, AVG(rating) AS avg_rating, COUNT(*) AS count
        FROM projects
        WHERE student_id = ?
        GROUP BY substr(date, 1, 7)
        """,
        (student_id,),
    ).fetchall()
    proj_by_month = {r["month"]: r for r in proj_rows}

    course_rows = conn.execute(
        """
        SELECT substr(date, 1, 7) AS month, COUNT(*) AS count
        FROM courses_completed
        WHERE student_id = ?
        GROUP BY substr(date, 1, 7)
        """,
        (student_id,),
    ).fetchall()
    course_by_month = {r["month"]: r["count"] for r in course_rows}

    all_months = sorted({r["month"] for r in rows} | set(proj_by_month.keys()) | set(course_by_month.keys()))
    assess_by_month = {r["month"]: r for r in rows}

    timeline: list[dict[str, Any]] = []
    for month in all_months:
        a = assess_by_month.get(month)
        p = proj_by_month.get(month)
        c_count = course_by_month.get(month, 0)

        a_score = round(float(a["avg_score"]), 1) if a else None
        p_score = round(_normalize_project_rating(float(p["avg_rating"])), 1) if p else None

        parts = []
        if a_score is not None:
            parts.append((a_score, 0.5))
        if p_score is not None:
            parts.append((p_score, 0.3))
        if c_count > 0:
            parts.append((95.0, 0.2))
        composite = round(sum(v * w for v, w in parts) / sum(w for _, w in parts), 1) if parts else 0.0

        timeline.append(
            {
                "month": month,
                "composite_score": composite,
                "assessment_avg": a_score,
                "project_avg": p_score,
                "courses_completed": c_count,
                "activities": (int(a["count"]) if a else 0) + (int(p["count"]) if p else 0) + int(c_count),
            }
        )
    return timeline


def compute_student_support_flags(
    conn: sqlite3.Connection | None,
    student: dict[str, Any],
    profile: dict[str, dict[str, Any]],
    role_match: dict[str, Any],
    reference_date: date,
    student_assessments: dict[str, list[tuple[float, str]]] | None = None,
    student_projects: dict[str, list[tuple[float, str]]] | None = None,
    student_courses: dict[str, list[str]] | None = None,
) -> list[dict[str, Any]]:
    """Transparent rule-based support flags with exact fired rules and computed evidence."""
    flags: list[dict[str, Any]] = []

    if student_assessments is not None:
        assess_list = sorted(
            [(score, dt) for items in student_assessments.values() for score, dt in items],
            key=lambda x: x[1],
        )
    elif conn is not None:
        assess_rows = conn.execute(
            "SELECT score, date FROM assessments WHERE student_id = ? ORDER BY date ASC",
            (student["id"],),
        ).fetchall()
        assess_list = [(float(r["score"]), r["date"]) for r in assess_rows]
    else:
        assess_list = []

    # Rule 1: Falling assessment scores (last 60 days vs earlier assessments)
    if len(assess_list) >= 4:
        recent_scores = [
            score
            for score, dt in assess_list
            if (reference_date - _parse_date(dt)).days <= 60
        ]
        older_scores = [
            score
            for score, dt in assess_list
            if (reference_date - _parse_date(dt)).days > 60
        ]
        if len(recent_scores) >= 2 and len(older_scores) >= 2:
            recent_avg = sum(recent_scores) / len(recent_scores)
            older_avg = sum(older_scores) / len(older_scores)
            drop = older_avg - recent_avg
            if drop >= 8.0:
                flags.append(
                    {
                        "rule": "Falling assessment trend",
                        "severity": "high" if drop >= 14.0 else "medium",
                        "detail": (
                            f"Test average fell from {older_avg:.1f} to {recent_avg:.1f} in the last 60 days."
                        ),
                    }
                )

    # Rule 2: Many large gaps (>= 4 target-role skills with >= 25 pt gap)
    large_gaps = [m for m in role_match["missing_skills"] if m["gap"] >= 25.0]
    if len(large_gaps) >= 4:
        top_names = ", ".join(m["skill_name"] for m in large_gaps[:3])
        flags.append(
            {
                "rule": "Multiple large skill gaps",
                "severity": "high" if len(large_gaps) >= 6 else "medium",
                "detail": (
                    f"{len(large_gaps)} required skills are 25 or more points short: {top_names}"
                    f"{' and others' if len(large_gaps) > 3 else ''}."
                ),
            }
        )

    # Rule 3: Inactivity (> 35 days since last assessment, project, or course)
    last_dt_str: str | None = None
    if student_assessments is not None and student_projects is not None and student_courses is not None:
        all_dates = (
            [dt for _, dt in assess_list]
            + [dt for items in student_projects.values() for _, dt in items]
            + [dt for items in student_courses.values() for dt in items]
        )
        if all_dates:
            last_dt_str = max(all_dates)
    elif conn is not None:
        last_row = conn.execute(
            """
            SELECT MAX(dt) AS last_dt FROM (
                SELECT MAX(date) AS dt FROM assessments WHERE student_id = ?
                UNION ALL
                SELECT MAX(date) AS dt FROM projects WHERE student_id = ?
                UNION ALL
                SELECT MAX(date) AS dt FROM courses_completed WHERE student_id = ?
            )
            """,
            (student["id"], student["id"], student["id"]),
        ).fetchone()
        if last_row and last_row["last_dt"]:
            last_dt_str = last_row["last_dt"]

    if last_dt_str:
        days_inactive = (reference_date - _parse_date(last_dt_str)).days
        if days_inactive >= 35:
            flags.append(
                {
                    "rule": "Extended inactivity",
                    "severity": "high" if days_inactive >= 55 else "medium",
                    "detail": f"No tests, projects or courses for {days_inactive} days (last on {last_dt_str}).",
                }
            )
    else:
        flags.append(
            {
                "rule": "No recorded activity",
                "severity": "high",
                "detail": "No tests, projects or courses on record yet.",
            }
        )

    # Rule 4: Low target role match (< 50%)
    if role_match["match_pct"] < 50.0:
        flags.append(
            {
                "rule": "Low target role readiness",
                "severity": "medium",
                "detail": f"Career match is {role_match['match_pct']:.1f}%, below the 50% mark.",
            }
        )

    return flags


def _roster_entry(
    student: dict[str, Any], profile: dict[str, dict[str, Any]], match: dict[str, Any], flags: list[dict[str, Any]]
) -> dict[str, Any]:
    """One student's overview in a line. Skills without marks are left out of the averages."""
    measured = [p for p in profile.values() if p["has_data"]]
    by_category: dict[str, list[float]] = defaultdict(list)
    for p in measured:
        by_category[p["category"]].append(p["proficiency"])
    best = max(measured, key=lambda p: p["proficiency"], default=None)
    # Already sorted with the most important gap first.
    gap = next(iter(match["missing_skills"]), None)
    return {
        **student,
        "target_role_name": match["role_name"],
        "role_match_pct": match["match_pct"],
        "skills_met": len(match["met_skills"]),
        "skills_needed": len(match["met_skills"]) + len(match["missing_skills"]),
        "assessed_skills": len(measured),
        "avg_score": round(sum(p["proficiency"] for p in measured) / len(measured), 1) if measured else None,
        "category_scores": {c: round(sum(v) / len(v), 1) for c, v in by_category.items()},
        "strongest": {"skill_name": best["skill_name"], "score": best["proficiency"]} if best else None,
        "biggest_gap": {
            "skill_name": gap["skill_name"],
            "score": gap["proficiency"] if profile[gap["skill_id"]]["has_data"] else None,
            "required": gap["required_level"],
        } if gap else None,
        "flags": [f["rule"] for f in flags],
    }


def compute_faculty_analytics(conn: sqlite3.Connection) -> dict[str, Any]:
    """Compute cohort heatmap, common gaps, K-means clusters, and flagged students."""
    catalog = load_catalog_maps(conn)
    ref_date = get_reference_date(conn)
    students = [dict(r) for r in conn.execute("SELECT id, name, program, semester, target_role FROM students ORDER BY id")]

    if not students:
        return {
            "total_students": 0,
            "avg_role_match": 0.0,
            "flagged_count": 0,
            "heatmap": [],
            "common_gaps": [],
            "clusters": [],
            "students_needing_support": [],
            "roster": [],
            "reference_date": ref_date.isoformat(),
        }

    skill_ids = [s["id"] for s in catalog["skills"]]
    skill_by_id = catalog["skill_by_id"]

    # Preload bulk evidence for fast <500ms cohort computation
    assess_bulk: dict[str, dict[str, list[tuple[float, str]]]] = defaultdict(lambda: defaultdict(list))
    for r in conn.execute("SELECT student_id, skill_id, score, date FROM assessments"):
        assess_bulk[r["student_id"]][r["skill_id"]].append((float(r["score"]), r["date"]))

    proj_bulk: dict[str, dict[str, list[tuple[float, str]]]] = defaultdict(lambda: defaultdict(list))
    for r in conn.execute("SELECT student_id, skill_id, rating, date FROM projects"):
        proj_bulk[r["student_id"]][r["skill_id"]].append((float(r["rating"]), r["date"]))

    course_bulk: dict[str, dict[str, list[str]]] = defaultdict(lambda: defaultdict(list))
    for r in conn.execute("SELECT student_id, skill_id, date FROM courses_completed"):
        course_bulk[r["student_id"]][r["skill_id"]].append(r["date"])

    self_bulk = {
        (r["student_id"], r["skill_id"]): float(r["level"])
        for r in conn.execute("SELECT student_id, skill_id, level FROM self_reports")
    }

    matrix_rows: list[list[float]] = []
    student_profiles: dict[str, dict[str, dict[str, Any]]] = {}
    student_role_matches: dict[str, dict[str, Any]] = {}
    gap_accumulator: dict[str, list[float]] = defaultdict(list)

    for stu in students:
        sid_stu = stu["id"]
        prof_dict: dict[str, dict[str, Any]] = {}
        vec: list[float] = []
        for sk in catalog["skills"]:
            sk_id = sk["id"]
            calc = compute_skill_proficiency(
                assess_bulk[sid_stu].get(sk_id, []),
                proj_bulk[sid_stu].get(sk_id, []),
                course_bulk[sid_stu].get(sk_id, []),
                ref_date,
                self_bulk.get((sid_stu, sk_id)),
            )
            prof_dict[sk_id] = {
                "skill_id": sk_id,
                "skill_name": sk["name"],
                "category": sk["category"],
                **calc,
            }
            vec.append(calc["proficiency"] if calc["has_data"] else np.nan)
        matrix_rows.append(vec)
        student_profiles[sid_stu] = prof_dict

        role_id = stu["target_role"]
        role_obj = catalog["role_by_id"].get(role_id) or catalog["roles"][0]
        target_match = compute_single_role_match(
            prof_dict,
            role_obj,
            catalog["role_reqs"].get(role_obj["id"], []),
            skill_by_id,
        )
        student_role_matches[sid_stu] = target_match

        for m in target_match["missing_skills"]:
            gap_accumulator[m["skill_id"]].append(m["gap"])

    # Unassessed skills stay NaN so they are left out of averages instead of counting as zero.
    X = np.array(matrix_rows, dtype=float)
    known = ~np.isnan(X)

    def known_mean(values: np.ndarray) -> float | None:
        present = values[~np.isnan(values)]
        return round(float(present.mean()), 1) if present.size else None

    # Cohort heatmap: average proficiency per skill grouped by category & program
    programs = sorted({s["program"] for s in students})
    program_indices: dict[str, list[int]] = defaultdict(list)
    for idx, stu in enumerate(students):
        program_indices[stu["program"]].append(idx)

    heatmap: list[dict[str, Any]] = []
    for sk_idx, sk in enumerate(catalog["skills"]):
        col = X[:, sk_idx]
        by_program = {
            prog: known_mean(X[idxs, sk_idx])
            for prog, idxs in program_indices.items()
        }
        heatmap.append(
            {
                "skill_id": sk["id"],
                "skill_name": sk["name"],
                "category": sk["category"],
                "cohort_avg": known_mean(col),
                "assessed_students": int(known[:, sk_idx].sum()),
                "below_50_pct": (
                    round(float(np.mean(col[known[:, sk_idx]] < 50.0) * 100.0), 1) if known[:, sk_idx].any() else None
                ),
                "by_program": by_program,
            }
        )

    # Common gaps across target roles
    common_gaps: list[dict[str, Any]] = []
    for sk_id, gaps in gap_accumulator.items():
        common_gaps.append(
            {
                "skill_id": sk_id,
                "skill_name": skill_by_id[sk_id]["name"],
                "category": skill_by_id[sk_id]["category"],
                "students_with_gap": len(gaps),
                "avg_gap": round(sum(gaps) / len(gaps), 1),
            }
        )
    common_gaps.sort(key=lambda g: (g["students_with_gap"] * g["avg_gap"]), reverse=True)

    # K-means clustering on skill vectors (k=5, or fewer if small dataset)
    n_clusters = min(5, len(students))
    clusters: list[dict[str, Any]] = []
    if n_clusters >= 1:
        kmeans = KMeans(n_clusters=n_clusters, random_state=42, n_init=3)
        # K-means needs complete vectors, so a missing skill takes the cohort average: neutral, not weak.
        col_means = np.array([known_mean(X[:, i]) or 0.0 for i in range(X.shape[1])])
        labels = kmeans.fit_predict(np.where(known, X, col_means))
        for cid in range(n_clusters):
            member_idxs = [i for i, lbl in enumerate(labels) if lbl == cid]
            members = X[member_idxs]
            # Describe the group only by skills that a fair share of its members were assessed on.
            min_known = max(1, int(len(member_idxs) * 0.15))
            ranked = sorted(
                (
                    (i, float(np.nanmean(members[:, i])))
                    for i in range(X.shape[1])
                    if (~np.isnan(members[:, i])).sum() >= min_known
                ),
                key=lambda t: t[1],
                reverse=True,
            )
            if not ranked:
                ranked = [(i, float(col_means[i])) for i in range(X.shape[1])]
            strongest = [
                {"skill_id": skill_ids[i], "skill_name": skill_by_id[skill_ids[i]]["name"], "avg": round(float(v), 1)}
                for i, v in ranked[:2]
            ]
            weakest = [
                {"skill_id": skill_ids[i], "skill_name": skill_by_id[skill_ids[i]]["name"], "avg": round(float(v), 1)}
                for i, v in ranked[-2:]
            ]
            member_matches = [student_role_matches[students[i]["id"]]["match_pct"] for i in member_idxs]
            clusters.append(
                {
                    "cluster_id": cid,
                    "label": f"Strong in {strongest[0]['skill_name']} · Developing {weakest[-1]['skill_name']}",
                    "student_count": len(member_idxs),
                    "avg_proficiency": known_mean(members) or 0.0,
                    "avg_role_match": round(sum(member_matches) / len(member_matches), 1) if member_matches else 0.0,
                    "strongest_skills": strongest,
                    "weakest_skills": weakest,
                    "sample_students": [students[i]["name"] for i in member_idxs[:5]],
                }
            )
        clusters.sort(key=lambda c: c["avg_proficiency"], reverse=True)

    # Support flags
    students_needing_support: list[dict[str, Any]] = []
    roster: list[dict[str, Any]] = []
    for stu in students:
        sid_stu = stu["id"]
        flags = compute_student_support_flags(
            None,
            stu,
            student_profiles[sid_stu],
            student_role_matches[sid_stu],
            ref_date,
            student_assessments=assess_bulk[sid_stu],
            student_projects=proj_bulk[sid_stu],
            student_courses=course_bulk[sid_stu],
        )
        match = student_role_matches[sid_stu]
        roster.append(_roster_entry(stu, student_profiles[sid_stu], match, flags))
        if flags:
            students_needing_support.append(
                {
                    "student_id": sid_stu,
                    "name": stu["name"],
                    "program": stu["program"],
                    "semester": stu["semester"],
                    "target_role": stu["target_role"],
                    "target_role_name": student_role_matches[sid_stu]["role_name"],
                    "role_match_pct": student_role_matches[sid_stu]["match_pct"],
                    "flags": flags,
                    "flag_count": len(flags),
                    "max_severity": "high" if any(f["severity"] == "high" for f in flags) else "medium",
                }
            )
    students_needing_support.sort(
        key=lambda s: (1 if s["max_severity"] == "high" else 0, s["flag_count"], -s["role_match_pct"]),
        reverse=True,
    )

    avg_match = sum(m["match_pct"] for m in student_role_matches.values()) / len(student_role_matches)
    return {
        "total_students": len(students),
        "programs": programs,
        "avg_role_match": round(avg_match, 1),
        "flagged_count": len(students_needing_support),
        "heatmap": heatmap,
        "common_gaps": common_gaps[:12],
        "clusters": clusters,
        "students_needing_support": students_needing_support,
        "roster": roster,
        "reference_date": ref_date.isoformat(),
    }


def simulate_what_if(
    profile: dict[str, dict[str, Any]],
    simulated_skills: list[dict[str, Any]],
    active_role: str,
    catalog: dict[str, Any],
    completed_resource_ids: set[str] | None = None,
    awaiting_skill_ids: set[str] | None = None,
) -> dict[str, Any]:
    """Counterfactual What-If simulation without mutating persistent student evidence."""
    sim_profile: dict[str, dict[str, Any]] = {sid: dict(entry) for sid, entry in profile.items()}

    role_req_map = {
        r["skill_id"]: float(r["required_level"])
        for r in catalog["role_reqs"].get(active_role, [])
    }

    applied_skills: list[dict[str, Any]] = []
    for item in simulated_skills:
        sid = item.get("skill_id")
        if not sid or sid not in sim_profile:
            continue
        default_target = max(85.0, role_req_map.get(sid, 85.0))
        raw_val = item.get("proficiency")
        target_val = float(raw_val) if raw_val is not None else default_target
        target_val = round(max(0.0, min(100.0, target_val)), 1)

        before_val = sim_profile[sid]["proficiency"] if sim_profile[sid]["has_data"] else None
        sim_profile[sid]["proficiency"] = target_val
        sim_profile[sid]["has_data"] = True
        sim_profile[sid]["confidence"] = "Simulated"
        applied_skills.append(
            {
                "skill_id": sid,
                "skill_name": sim_profile[sid]["skill_name"],
                "before": before_val,
                "simulated": target_val,
            }
        )

    baseline_matches = compute_role_matches(profile, catalog)
    sim_matches = compute_role_matches(sim_profile, catalog)
    base_by_id = {m["role_id"]: m for m in baseline_matches}
    sim_by_id = {m["role_id"]: m for m in sim_matches}

    base_active = base_by_id[active_role]
    sim_active = sim_by_id[active_role]
    sim_path = compute_learning_path(
        sim_profile, active_role, catalog, completed_resource_ids, awaiting_skill_ids
    )

    role_deltas = [
        {
            "role_id": m["role_id"],
            "role_name": m["role_name"],
            "baseline_pct": base_by_id[m["role_id"]]["match_pct"],
            "simulated_pct": m["match_pct"],
            "delta": round(m["match_pct"] - base_by_id[m["role_id"]]["match_pct"], 1),
        }
        for m in sim_matches
    ]

    return {
        "active_role": active_role,
        "role_name": sim_active["role_name"],
        "applied_skills": applied_skills,
        "baseline_match": base_active["match_pct"],
        "simulated_match": sim_active["match_pct"],
        "match_delta": round(sim_active["match_pct"] - base_active["match_pct"], 1),
        "remaining_gaps": sim_active["missing_skills"],
        "role_deltas": role_deltas,
        "simulated_learning_path": sim_path,
        "simulated_total_hours": round(sum(s["estimated_hours"] for s in sim_path), 1),
    }


def compute_weekly_study_planner(
    learning_path: list[dict[str, Any]],
    hours_per_week: float,
) -> dict[str, Any]:
    """Pack topologically ordered learning path steps into weekly schedules without violating prerequisite order."""
    weekly_cap = max(1.0, min(60.0, float(hours_per_week)))
    if not learning_path:
        return {
            "hours_per_week": weekly_cap,
            "total_hours": 0.0,
            "total_weeks": 0,
            "weeks": [],
        }

    weeks: list[dict[str, Any]] = []
    cur_week_num = 1
    cur_used = 0.0
    cur_items: list[dict[str, Any]] = []

    def flush_week() -> None:
        nonlocal cur_week_num, cur_used, cur_items
        if not cur_items:
            return
        weeks.append(
            {
                "week": cur_week_num,
                "allocated_hours": round(cur_used, 1),
                "remaining_capacity": round(max(0.0, weekly_cap - cur_used), 1),
                "items": cur_items,
            }
        )
        cur_week_num += 1
        cur_used = 0.0
        cur_items = []

    for item in learning_path:
        rem = float(item["estimated_hours"])
        if rem <= 0:
            continue
        while rem > 1e-6:
            avail = weekly_cap - cur_used
            if avail <= 1e-6:
                flush_week()
                avail = weekly_cap
            take = min(rem, avail)
            rem = round(rem - take, 2)
            cur_used = round(cur_used + take, 2)
            cur_items.append(
                {
                    "step": item["step"],
                    "skill_id": item["skill_id"],
                    "skill_name": item["skill_name"],
                    "category": item["category"],
                    "hours_this_week": round(take, 1),
                    "total_skill_hours": item["estimated_hours"],
                    "resource_title": item["resource_title"],
                    "resource_url": item["resource_url"],
                    "resource_level": item["resource_level"],
                    "prerequisite_names": item["prerequisite_names"],
                    "completed_this_week": rem <= 1e-6,
                }
            )
            if cur_used >= weekly_cap - 1e-6:
                flush_week()

    flush_week()
    total_hours = round(sum(float(i["estimated_hours"]) for i in learning_path), 1)
    return {
        "hours_per_week": weekly_cap,
        "total_hours": total_hours,
        "total_weeks": len(weeks),
        "weeks": weeks,
    }

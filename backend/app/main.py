"""FastAPI application for SkillOrbit."""

from __future__ import annotations

import math
import sqlite3
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from app import records, signups, tutor
from app.auth import can_view_student, ensure_accounts, faculty_only, optional_user, own_practice, router as auth_router, signed_in
from app.csv_importer import MAX_CSV_BYTES, SAMPLE_BAD_CSV, SAMPLE_GOOD_CSV, build_marks_sheet, validate_and_import_csv
from app.dates import parse_record_date
from app.db import get_connection, get_db_path, init_schema
from app.mentor import answer_student_mentor_query
from app.pdf_report import build_student_report_pdf
from app.resume_parser import SAMPLE_RESUME_TEXT, extract_resume_text, suggest_skills_from_resume
from app.engine import (
    compute_faculty_analytics,
    compute_learning_path,
    compute_progress_over_time,
    compute_role_matches,
    compute_student_skill_profile,
    compute_student_support_flags,
    compute_weekly_study_planner,
    get_reference_date,
    load_catalog_maps,
    load_completion_state,
    simulate_what_if,
)
from app.seed import seed_database, widen_demo_data
from app.telemetry import ensure_demo_practice


@asynccontextmanager
async def lifespan(_: FastAPI):
    with get_connection() as conn:
        init_schema(conn)
        seed_database(conn, seed=42, force=False)
        widen_demo_data(conn)
        ensure_demo_practice(conn)
        ensure_accounts(conn)
        _refresh_class(conn)
    yield


app = FastAPI(
    title="SkillOrbit API",
    description="Intelligent Skill Mapping and Personalized Learning Recommendations Engine",
    version="1.0.0",
    lifespan=lifespan,
)

app.include_router(auth_router)

# The landing page follows these synthetic students, so their skill data can be seen without signing in.
SHOWCASE_STUDENTS = {"STU-0001", "STU-0004", "STU-0010"}

MAX_RESUME_BYTES = 5 * 1024 * 1024

_FACULTY_CACHE: dict[str, Any] = {"version": -1, "data": None, "roster": []}
_TUTOR_CACHE: dict[str, Any] = {"key": None, "data": None}
_DATA_VERSION = 0


def _bump_data_version() -> None:
    global _DATA_VERSION
    _DATA_VERSION += 1


def _refresh_class(conn: sqlite3.Connection) -> None:
    version = _DATA_VERSION
    data = compute_faculty_analytics(conn)
    # The full list is large, so it has its own endpoint.
    roster = data.pop("roster")
    _FACULTY_CACHE.update(version=version, data={"synthetic_data": True, **data}, roster=roster)


def _class_data() -> dict[str, Any]:
    if _FACULTY_CACHE["version"] != _DATA_VERSION or _FACULTY_CACHE["data"] is None:
        with get_connection() as conn:
            _refresh_class(conn)
    return _FACULTY_CACHE


app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class CompleteSkillRequest(BaseModel):
    skill_id: str
    resource_id: str | None = None


class UpdateTargetRoleRequest(BaseModel):
    target_role: str


class AddAssessmentRequest(BaseModel):
    skill_id: str
    score: float = Field(ge=0.0, le=100.0)
    date: str | None = None

    @field_validator("date")
    @classmethod
    def _valid_date(cls, value: str | None) -> str | None:
        return parse_record_date(value).isoformat() if value is not None else None


class SimulatedSkillInput(BaseModel):
    skill_id: str
    proficiency: float | None = Field(default=None, ge=0.0, le=100.0)


class WhatIfRequest(BaseModel):
    skills: list[SimulatedSkillInput] = Field(default_factory=list)
    role_id: str | None = None


class ConfirmedSkillItem(BaseModel):
    skill_id: str
    proficiency: float = Field(ge=0.0, le=100.0)


class ConfirmSkillsRequest(BaseModel):
    skills: list[ConfirmedSkillItem] = Field(default_factory=list)


class MentorQueryRequest(BaseModel):
    message: str
    role_id: str | None = None


def _compute_constellation_layout(
    catalog: dict[str, Any],
    profile: dict[str, dict[str, Any]] | None = None,
    active_path_ids: set[str] | None = None,
    target_role: str | None = None,
    learning_path: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Lay the skills out as a solar system: one orbit per prerequisite depth."""
    skills = catalog["skills"]
    prereqs = catalog["prereqs_by_skill"]
    dependents = catalog["dependents_by_skill"]

    role_req_map: dict[str, dict[str, float]] = {}
    if target_role and target_role in catalog["role_reqs"]:
        for req in catalog["role_reqs"][target_role]:
            role_req_map[req["skill_id"]] = {
                "required": float(req["required_level"]),
                "weight": float(req["weight"]),
            }

    path_step_by_id: dict[str, dict[str, Any]] = {}
    if learning_path:
        for item in learning_path:
            path_step_by_id[item["skill_id"]] = item

    depth_cache: dict[str, int] = {}

    def get_depth(sid: str) -> int:
        if sid in depth_cache:
            return depth_cache[sid]
        ps = prereqs.get(sid, [])
        d = 0 if not ps else 1 + max(get_depth(p) for p in ps)
        depth_cache[sid] = d
        return d

    categories = sorted({s["category"] for s in skills})
    cat_index = {c: idx for idx, c in enumerate(categories)}

    # Each skill orbits the centre on the ring for its prerequisite depth, spread evenly and grouped by category.
    rings: dict[int, list[dict[str, Any]]] = {}
    for sk in skills:
        rings.setdefault(get_depth(sk["id"]), []).append(sk)
    position_by_id: dict[str, list[float]] = {}
    for depth, members in rings.items():
        members.sort(key=lambda sk: (cat_index[sk["category"]], sk["name"]))
        radius = 2.5 + depth * 1.55
        for idx, sk in enumerate(members):
            angle = (idx + 0.5 * (depth % 2)) / len(members) * math.tau + depth * 0.35
            position_by_id[sk["id"]] = [
                round(math.cos(angle) * radius, 3),
                round(math.sin(angle * 2 + depth) * 0.28, 3),
                round(math.sin(angle) * radius, 3),
            ]

    nodes: list[dict[str, Any]] = []
    for sk in skills:
        sid = sk["id"]
        cat = sk["category"]
        depth = get_depth(sid)
        path_item = path_step_by_id.get(sid)

        prof_entry = profile.get(sid) if profile else None
        has_data = bool(prof_entry and prof_entry["has_data"])
        prof = prof_entry["proficiency"] if (prof_entry and has_data) else None

        req_info = role_req_map.get(sid)
        role_target = req_info["required"] if req_info else 75.0
        role_w = req_info["weight"] if req_info else 0.75

        if not has_data:
            status = "no_data"
        elif path_item is not None:
            # Any skill inside the active learning path has a remaining gap against role target
            status = "developing" if (prof is not None and prof >= 55.0) else "gap"
        elif prof is not None and prof >= role_target:
            status = "mastered"
        elif prof is not None and prof >= 55.0:
            status = "developing"
        else:
            status = "gap"

        centrality_bonus = min(0.45, len(dependents.get(sid, [])) * 0.08)
        importance = round(max(0.65, min(1.85, role_w + centrality_bonus)), 2)

        nodes.append(
            {
                "id": sid,
                "name": sk["name"],
                "category": cat,
                "depth": depth,
                "position": position_by_id[sid],
                "prerequisites": prereqs.get(sid, []),
                "dependents": dependents.get(sid, []),
                "proficiency": prof,
                "has_data": has_data,
                "required_level": role_target if req_info else None,
                "confidence": prof_entry["confidence"] if prof_entry else None,
                "status": status,
                "importance": importance,
                "in_recommended_path": sid in (active_path_ids or set()),
                "path_step": int(path_item["step"]) if path_item else None,
            }
        )

    edges: list[dict[str, str]] = []
    for sid, pre_list in prereqs.items():
        for pre in pre_list:
            edges.append({"source": pre, "target": sid})

    return {"nodes": nodes, "edges": edges, "categories": categories}


def _build_student_dashboard_payload(
    conn, student_id: str, role_override: str | None = None
) -> dict[str, Any]:
    student_row = conn.execute(
        "SELECT id, name, program, semester, target_role FROM students WHERE id = ?",
        (student_id,),
    ).fetchone()
    if not student_row:
        raise HTTPException(status_code=404, detail=f"Student '{student_id}' not found.")

    student = dict(student_row)
    catalog = load_catalog_maps(conn)
    ref_date = get_reference_date(conn)

    active_role = role_override or student["target_role"]
    if active_role not in catalog["role_by_id"]:
        raise HTTPException(status_code=400, detail=f"Unknown role '{active_role}'.")

    profile = compute_student_skill_profile(conn, student_id, catalog, ref_date)
    role_matches = compute_role_matches(profile, catalog)
    active_match = next(m for m in role_matches if m["role_id"] == active_role)

    completed_res_ids, awaiting_ids = load_completion_state(conn, student_id)

    learning_path = compute_learning_path(profile, active_role, catalog, completed_res_ids, awaiting_ids)
    progress = compute_progress_over_time(conn, student_id)
    flags = compute_student_support_flags(conn, student, profile, active_match, ref_date)

    # Category averages use assessed skills only; a category with none is reported as null, not 0.
    by_category: dict[str, list[dict[str, Any]]] = {}
    for sk in profile.values():
        by_category.setdefault(sk["category"], []).append(sk)
    role_levels = [float(r["required_level"]) for r in catalog["role_reqs"].get(active_role, [])]
    role_target = round(sum(role_levels) / len(role_levels), 1) if role_levels else 0.0
    category_radar = []
    for cat, items in sorted(by_category.items()):
        scores = [i["proficiency"] for i in items if i["has_data"]]
        category_radar.append(
            {
                "category": cat,
                "proficiency": round(sum(scores) / len(scores), 1) if scores else None,
                "assessed": len(scores),
                "total": len(items),
                "target": role_target,
            }
        )

    required_by_skill = {r["skill_id"]: float(r["required_level"]) for r in catalog["role_reqs"].get(active_role, [])}
    awaiting_assessment = [
        {
            "skill_id": sid,
            "skill_name": profile[sid]["skill_name"],
            "proficiency": profile[sid]["proficiency"],
            "required_level": required_by_skill.get(sid, 65.0),
        }
        for sid in sorted(awaiting_ids)
        if profile[sid]["proficiency"] < required_by_skill.get(sid, 65.0)
    ]

    all_skills_sorted = sorted(profile.values(), key=lambda s: s["proficiency"], reverse=True)
    strengths = [s for s in all_skills_sorted if s["proficiency"] >= 70.0][:6]
    if not strengths:
        strengths = [s for s in all_skills_sorted if s["evidence_count"] > 0][:4]

    path_skill_ids = {item["skill_id"] for item in learning_path}
    constellation = _compute_constellation_layout(
        catalog,
        profile,
        path_skill_ids,
        target_role=active_role,
        learning_path=learning_path,
    )

    return {
        "synthetic_data": True,
        "reference_date": ref_date.isoformat(),
        "student": student,
        "active_role": active_role,
        "active_role_match": active_match,
        "role_matches": role_matches,
        "skills": list(profile.values()),
        "category_radar": category_radar,
        "strengths": strengths,
        "gaps": active_match["missing_skills"],
        "learning_path": learning_path,
        "awaiting_assessment": awaiting_assessment,
        "total_path_hours": round(sum(item["estimated_hours"] for item in learning_path), 1),
        "progress_over_time": progress,
        "support_flags": flags,
        "constellation": constellation,
    }


@app.get("/api/health")
def health() -> dict[str, Any]:
    with get_connection() as conn:
        counts = {
            "students": conn.execute("SELECT COUNT(*) FROM students").fetchone()[0],
            "skills": conn.execute("SELECT COUNT(*) FROM skills").fetchone()[0],
            "roles": conn.execute("SELECT COUNT(*) FROM roles").fetchone()[0],
            "resources": conn.execute("SELECT COUNT(*) FROM resources").fetchone()[0],
        }
    return {"status": "ok", "synthetic_data": True, "counts": counts}


@app.get("/api/constellation")
def get_constellation(
    student_id: str | None = Query(default=None),
    user: dict[str, Any] | None = Depends(optional_user),
) -> dict[str, Any]:
    if student_id and student_id not in SHOWCASE_STUDENTS:
        can_view_student(student_id, signed_in(user))
    with get_connection() as conn:
        catalog = load_catalog_maps(conn)
        profile = None
        path_ids: set[str] | None = None
        path: list[dict[str, Any]] = []
        target_role: str | None = None
        if student_id:
            stu = conn.execute("SELECT id, name, target_role FROM students WHERE id = ?", (student_id,)).fetchone()
            if not stu:
                raise HTTPException(status_code=404, detail="Student not found")
            target_role = stu["target_role"]
            profile = compute_student_skill_profile(conn, student_id, catalog)
            path = compute_learning_path(profile, target_role, catalog, *load_completion_state(conn, student_id))
            path_ids = {p["skill_id"] for p in path}
            layout = _compute_constellation_layout(
                catalog,
                profile,
                path_ids,
                target_role=target_role,
                learning_path=path,
            )
        else:
            layout = _compute_constellation_layout(catalog, None, None)

        # Annotate path items with explicit has_data so missing evidence renders "No data", never 0
        for item in path:
            prof_entry = profile.get(item["skill_id"]) if profile else None
            item["has_data"] = bool(prof_entry and prof_entry["has_data"])
            if not item["has_data"]:
                item["current_proficiency"] = None

        return {
            "synthetic_data": True,
            "roles": catalog["roles"],
            "learning_path": path,
            **layout,
        }


@app.get("/api/students", dependencies=[Depends(faculty_only)])
def list_students(
    search: str = Query(default=""),
    limit: int = Query(default=30, ge=1, le=300),
) -> dict[str, Any]:
    with get_connection() as conn:
        q = f"%{search.strip()}%"
        rows = conn.execute(
            """
            SELECT s.id, s.name, s.program, s.semester, s.target_role, r.name AS target_role_name,
                   u.email, u.last_login_at
            FROM students s
            LEFT JOIN roles r ON r.id = s.target_role
            LEFT JOIN users u ON u.student_id = s.id
            WHERE s.id LIKE ? OR s.name LIKE ? OR s.program LIKE ? OR u.email LIKE ?
            ORDER BY s.id ASC
            LIMIT ?
            """,
            (q, q, q, q, limit),
        ).fetchall()
        total = conn.execute("SELECT COUNT(*) FROM students").fetchone()[0]
    return {"synthetic_data": True, "total": total, "students": [dict(r) for r in rows]}


@app.get("/api/students/{student_id}/dashboard", dependencies=[Depends(can_view_student)])
def get_student_dashboard(
    student_id: str,
    role_id: str | None = Query(default=None),
) -> dict[str, Any]:
    with get_connection() as conn:
        return _build_student_dashboard_payload(conn, student_id, role_override=role_id)


@app.post("/api/students/{student_id}/complete")
def mark_skill_complete(
    student_id: str, body: CompleteSkillRequest, user: dict[str, Any] = Depends(faculty_only)
) -> dict[str, Any]:
    with get_connection() as conn:
        stu = conn.execute("SELECT id FROM students WHERE id = ?", (student_id,)).fetchone()
        if not stu:
            raise HTTPException(status_code=404, detail="Student not found.")
        sk = conn.execute("SELECT id FROM skills WHERE id = ?", (body.skill_id,)).fetchone()
        if not sk:
            raise HTTPException(status_code=404, detail="Skill not found.")

        if body.resource_id is not None:
            res = conn.execute(
                "SELECT 1 FROM resources WHERE id = ? AND skill_id = ?", (body.resource_id, body.skill_id)
            ).fetchone()
            if not res:
                raise HTTPException(status_code=400, detail="That resource does not belong to this skill.")

        # Only the completion itself is recorded. The marker remembers the newest assessment so the skill
        # stays off the path until a later assessment shows whether a gap is left.
        ref_dt = get_reference_date(conn).isoformat()
        marker = conn.execute("SELECT COALESCE(MAX(id), 0) FROM assessments").fetchone()[0]
        with conn:
            conn.execute(
                "INSERT INTO courses_completed (student_id, skill_id, date, resource_id, path_marker) "
                "VALUES (?, ?, ?, ?, ?)",
                (student_id, body.skill_id, ref_dt, body.resource_id, marker),
            )
            records.log_change(conn, user, student_id, f"Marked {records.skill_name(conn, body.skill_id)} complete")
        _bump_data_version()
        return _build_student_dashboard_payload(conn, student_id)


@app.patch("/api/students/{student_id}/target-role")
def update_target_role(
    student_id: str, body: UpdateTargetRoleRequest, user: dict[str, Any] = Depends(faculty_only)
) -> dict[str, Any]:
    with get_connection() as conn:
        records.update_student(conn, user, student_id, records.StudentUpdate(target_role=body.target_role))
        _bump_data_version()
        return _build_student_dashboard_payload(conn, student_id)


@app.post("/api/students/{student_id}/assessments")
def add_assessment(
    student_id: str, body: AddAssessmentRequest, user: dict[str, Any] = Depends(faculty_only)
) -> dict[str, Any]:
    with get_connection() as conn:
        entry = records.RecordInput(
            kind="assessment",
            skill_id=body.skill_id,
            value=body.score,
            date=body.date or get_reference_date(conn).isoformat(),
        )
        records.add_record(conn, user, student_id, entry)
        _bump_data_version()
        return _build_student_dashboard_payload(conn, student_id)


@app.post("/api/students/{student_id}/simulate", dependencies=[Depends(can_view_student)])
def simulate_student_what_if(student_id: str, body: WhatIfRequest) -> dict[str, Any]:
    with get_connection() as conn:
        stu = conn.execute(
            "SELECT id, target_role FROM students WHERE id = ?", (student_id,)
        ).fetchone()
        if not stu:
            raise HTTPException(status_code=404, detail="Student not found.")
        catalog = load_catalog_maps(conn)
        active_role = body.role_id or stu["target_role"]
        if active_role not in catalog["role_by_id"]:
            raise HTTPException(status_code=400, detail=f"Unknown role '{active_role}'.")
        ref_date = get_reference_date(conn)
        profile = compute_student_skill_profile(conn, student_id, catalog, ref_date)
        completed_res_ids, awaiting_ids = load_completion_state(conn, student_id)
        result = simulate_what_if(
            profile=profile,
            simulated_skills=[s.model_dump() for s in body.skills],
            active_role=active_role,
            catalog=catalog,
            completed_resource_ids=completed_res_ids,
            awaiting_skill_ids=awaiting_ids,
        )
        return {"synthetic_data": True, **result}


@app.get("/api/students/{student_id}/study-planner", dependencies=[Depends(can_view_student)])
def get_student_study_planner(
    student_id: str,
    hours_per_week: float = Query(default=8.0, ge=1.0, le=60.0),
    role_id: str | None = Query(default=None),
) -> dict[str, Any]:
    with get_connection() as conn:
        stu = conn.execute(
            "SELECT id, target_role FROM students WHERE id = ?", (student_id,)
        ).fetchone()
        if not stu:
            raise HTTPException(status_code=404, detail="Student not found.")
        catalog = load_catalog_maps(conn)
        active_role = role_id or stu["target_role"]
        if active_role not in catalog["role_by_id"]:
            raise HTTPException(status_code=400, detail=f"Unknown role '{active_role}'.")
        ref_date = get_reference_date(conn)
        profile = compute_student_skill_profile(conn, student_id, catalog, ref_date)
        completed_res_ids, awaiting_ids = load_completion_state(conn, student_id)
        learning_path = compute_learning_path(profile, active_role, catalog, completed_res_ids, awaiting_ids)
        planner = compute_weekly_study_planner(learning_path, hours_per_week)
        return {
            "synthetic_data": True,
            "student_id": student_id,
            "active_role": active_role,
            **planner,
        }


@app.get("/api/students/{student_id}/report.pdf", dependencies=[Depends(can_view_student)])
def export_student_report_pdf(
    student_id: str,
    role_id: str | None = Query(default=None),
) -> Response:
    with get_connection() as conn:
        payload = _build_student_dashboard_payload(conn, student_id, role_override=role_id)
    pdf_bytes = build_student_report_pdf(payload)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="SkillOrbit_{student_id}_Report.pdf"'
        },
    )


@app.get("/api/students/sample-resume", dependencies=[Depends(signed_in)])
def get_sample_resume() -> PlainTextResponse:
    return PlainTextResponse(content=SAMPLE_RESUME_TEXT, media_type="text/plain")


@app.post("/api/students/{student_id}/resume-parse", dependencies=[Depends(can_view_student)])
async def parse_student_resume(
    student_id: str,
    file: UploadFile | None = File(default=None),
    resume_text: str | None = Form(default=None),
) -> dict[str, Any]:
    with get_connection() as conn:
        stu = conn.execute("SELECT id FROM students WHERE id = ?", (student_id,)).fetchone()
        if not stu:
            raise HTTPException(status_code=404, detail="Student not found.")
        catalog = load_catalog_maps(conn)
        ref_date = get_reference_date(conn)
        profile = compute_student_skill_profile(conn, student_id, catalog, ref_date)

    extracted = ""
    filename = "pasted_resume.txt"
    if file is not None:
        raw = await file.read(MAX_RESUME_BYTES + 1)
        if len(raw) > MAX_RESUME_BYTES:
            raise HTTPException(status_code=413, detail="Resume files can be up to 5 MB.")
        filename = file.filename or "uploaded_resume.txt"
        extracted = extract_resume_text(filename, raw)
    elif resume_text:
        extracted = resume_text
    else:
        raise HTTPException(status_code=400, detail="Provide either a resume file or resume_text.")

    if not extracted.strip():
        raise HTTPException(
            status_code=422,
            detail="No readable text was found in that file. Scanned or image-only files are not supported; paste the text instead.",
        )

    suggestions = suggest_skills_from_resume(extracted, catalog, profile)
    return {
        "synthetic_data": True,
        "student_id": student_id,
        "filename": filename,
        "extracted_chars": len(extracted),
        "suggestions": suggestions,
    }


@app.post("/api/students/{student_id}/confirm-skills")
def confirm_resume_skills(
    student_id: str, body: ConfirmSkillsRequest, user: dict[str, Any] = Depends(faculty_only)
) -> dict[str, Any]:
    if not body.skills:
        raise HTTPException(status_code=400, detail="Select at least one skill to confirm.")
    with get_connection() as conn:
        stu = conn.execute("SELECT id FROM students WHERE id = ?", (student_id,)).fetchone()
        if not stu:
            raise HTTPException(status_code=404, detail="Student not found.")
        valid_ids = {r[0] for r in conn.execute("SELECT id FROM skills").fetchall()}
        ref_dt = get_reference_date(conn).isoformat()
        with conn:
            for item in body.skills:
                if item.skill_id not in valid_ids:
                    raise HTTPException(status_code=400, detail=f"Unknown skill_id '{item.skill_id}'.")
                conn.execute(
                    "INSERT INTO self_reports (student_id, skill_id, level, date) VALUES (?, ?, ?, ?) "
                    "ON CONFLICT(student_id, skill_id) DO UPDATE SET level = excluded.level, date = excluded.date",
                    (student_id, item.skill_id, item.proficiency, ref_dt),
                )
            records.log_change(conn, user, student_id, f"Saved {len(body.skills)} self-reported levels from a resume")
        _bump_data_version()
        return _build_student_dashboard_payload(conn, student_id)


@app.post("/api/students/{student_id}/mentor", dependencies=[Depends(can_view_student)])
def query_student_mentor(student_id: str, body: MentorQueryRequest) -> dict[str, Any]:
    with get_connection() as conn:
        payload = _build_student_dashboard_payload(conn, student_id, role_override=body.role_id)
        other_names = [
            r["name"] for r in conn.execute("SELECT name FROM students WHERE id != ?", (student_id,))
        ]
    result = answer_student_mentor_query(body.message, payload, other_names)
    return {
        "synthetic_data": True,
        "student_id": student_id,
        **result,
    }


def _tutor_context(conn: sqlite3.Connection) -> tuple[dict[str, Any], str]:
    return load_catalog_maps(conn), get_reference_date(conn).isoformat()


@app.get("/api/students/{student_id}/tutor", dependencies=[Depends(can_view_student)])
def get_tutor(student_id: str) -> dict[str, Any]:
    with get_connection() as conn:
        return tutor.tutor_state(conn, student_id, *_tutor_context(conn))


@app.post("/api/students/{student_id}/tutor/question", dependencies=[Depends(own_practice)])
def open_tutor_question(student_id: str, body: tutor.OpenInput) -> dict[str, Any]:
    with get_connection() as conn:
        return tutor.open_question(conn, student_id, *_tutor_context(conn), body.skill_id)


@app.post("/api/students/{student_id}/tutor/answer", dependencies=[Depends(own_practice)])
def answer_tutor_question(student_id: str, body: tutor.AnswerInput) -> dict[str, Any]:
    with get_connection() as conn:
        return tutor.answer_question(conn, student_id, body)


@app.post("/api/students/{student_id}/tutor/hint", dependencies=[Depends(own_practice)])
def get_tutor_hint(student_id: str, body: tutor.QuestionRef) -> dict[str, Any]:
    with get_connection() as conn:
        return tutor.give_hint(conn, student_id, body.question_id)


@app.post("/api/students/{student_id}/tutor/give-up", dependencies=[Depends(own_practice)])
def give_up_tutor_question(student_id: str, body: tutor.QuestionRef) -> dict[str, Any]:
    with get_connection() as conn:
        return tutor.give_up(conn, student_id, body.question_id)


@app.get("/api/faculty/tutor", dependencies=[Depends(faculty_only)])
def get_class_tutor() -> dict[str, Any]:
    with get_connection() as conn:
        # Practice doesn't touch the class data version, so its newest row is part of the key.
        latest = conn.execute("SELECT COALESCE(MAX(id), 0), COUNT(*) FROM practice").fetchone()
        key = (_DATA_VERSION, *latest, str(get_db_path()))
        if _TUTOR_CACHE["key"] != key:
            _TUTOR_CACHE.update(data=tutor.class_summary(conn, *_tutor_context(conn)), key=key)
    return _TUTOR_CACHE["data"]


@app.get("/api/students/{student_id}/records", dependencies=[Depends(can_view_student)])
def get_student_records(student_id: str) -> dict[str, Any]:
    with get_connection() as conn:
        return records.list_records(conn, student_id)


@app.post("/api/students/{student_id}/records")
def create_student_record(
    student_id: str, body: records.RecordInput, user: dict[str, Any] = Depends(faculty_only)
) -> dict[str, Any]:
    with get_connection() as conn:
        records.add_record(conn, user, student_id, body)
        _bump_data_version()
        return records.list_records(conn, student_id)


@app.patch("/api/students/{student_id}/records/{kind}/{record_id}")
def change_student_record(
    student_id: str,
    kind: records.RecordKind,
    record_id: int,
    body: records.RecordUpdate,
    user: dict[str, Any] = Depends(faculty_only),
) -> dict[str, Any]:
    with get_connection() as conn:
        records.update_record(conn, user, student_id, kind, record_id, body)
        _bump_data_version()
        return records.list_records(conn, student_id)


@app.delete("/api/students/{student_id}/records/{kind}/{record_id}")
def remove_student_record(
    student_id: str, kind: records.RecordKind, record_id: int, user: dict[str, Any] = Depends(faculty_only)
) -> dict[str, Any]:
    with get_connection() as conn:
        records.delete_record(conn, user, student_id, kind, record_id)
        _bump_data_version()
        return records.list_records(conn, student_id)


@app.patch("/api/students/{student_id}")
def change_student(
    student_id: str, body: records.StudentUpdate, user: dict[str, Any] = Depends(faculty_only)
) -> dict[str, Any]:
    with get_connection() as conn:
        records.update_student(conn, user, student_id, body)
        _bump_data_version()
        return records.list_records(conn, student_id)


@app.post("/api/faculty/accounts", status_code=201)
def create_account(body: records.AccountInput, user: dict[str, Any] = Depends(faculty_only)) -> dict[str, Any]:
    with get_connection() as conn:
        created = records.create_account(conn, user, body)
    _bump_data_version()
    return created


@app.post("/api/auth/signup", status_code=202)
def sign_up(body: signups.SignupInput) -> dict[str, str]:
    with get_connection() as conn:
        signups.request_account(conn, body)
    return {"status": "waiting"}


@app.get("/api/faculty/signups", dependencies=[Depends(faculty_only)])
def get_signups() -> dict[str, Any]:
    with get_connection() as conn:
        return signups.list_requests(conn)


@app.post("/api/faculty/signups/{request_id}")
def decide_signup(request_id: int, body: signups.SignupDecision, user: dict[str, Any] = Depends(faculty_only)) -> dict[str, Any]:
    with get_connection() as conn:
        signups.decide(conn, user, request_id, body.approve)
        waiting = signups.list_requests(conn)
    if body.approve:
        _bump_data_version()
    return waiting


@app.get("/api/public/students/{student_id}")
def get_showcase_student(student_id: str) -> dict[str, Any]:
    if student_id not in SHOWCASE_STUDENTS:
        raise HTTPException(status_code=404, detail="Not one of the sample students.")
    with get_connection() as conn:
        payload = _build_student_dashboard_payload(conn, student_id)
    for private in ("support_flags", "progress_over_time"):
        payload.pop(private)
    return payload


@app.get("/api/public/cohort")
def get_public_cohort() -> dict[str, Any]:
    """Class totals for the landing page, with nothing that identifies a student."""
    overview = get_faculty_overview()
    shared = ("synthetic_data", "total_students", "programs", "avg_role_match", "flagged_count", "heatmap", "common_gaps")
    clusters = [{k: v for k, v in c.items() if k != "sample_students"} for c in overview["clusters"]]
    return {**{k: overview[k] for k in shared}, "clusters": clusters}


@app.get("/api/faculty/overview", dependencies=[Depends(faculty_only)])
def get_faculty_overview() -> dict[str, Any]:
    return _class_data()["data"]


@app.get("/api/faculty/students", dependencies=[Depends(faculty_only)])
def get_all_students() -> dict[str, Any]:
    """Every student's overview in one line each, for the list faculty search, filter and sort."""
    return {"synthetic_data": True, "students": _class_data()["roster"]}


@app.post("/api/faculty/import-csv")
async def import_csv(
    file: UploadFile = File(...), user: dict[str, Any] = Depends(faculty_only)
) -> JSONResponse:
    raw = await file.read(MAX_CSV_BYTES + 1)
    with get_connection() as conn:
        result = validate_and_import_csv(conn, raw)
        if result["ok"]:
            with conn:
                for s in result["students"]:
                    records.log_change(conn, user, s["id"], f"Imported {s['marks']} records from {file.filename or 'a CSV file'}")
    if result["ok"]:
        _bump_data_version()
    status_code = 200 if result["ok"] else 422
    return JSONResponse(status_code=status_code, content=result)


@app.get("/api/faculty/sample-csv/{kind}", dependencies=[Depends(faculty_only)])
def download_sample_csv(kind: str) -> PlainTextResponse:
    if kind == "good":
        return PlainTextResponse(
            content=SAMPLE_GOOD_CSV,
            media_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="skillorbit_sample_valid.csv"'},
        )
    if kind == "marks":
        with get_connection() as conn:
            content = build_marks_sheet(conn)
        return PlainTextResponse(
            content=content,
            media_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="skillorbit_class_marks.csv"'},
        )
    if kind == "bad":
        return PlainTextResponse(
            content=SAMPLE_BAD_CSV,
            media_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="skillorbit_sample_errors.csv"'},
        )
    raise HTTPException(status_code=404, detail="Kind must be 'marks', 'good' or 'bad'.")


@app.post("/api/faculty/reset-demo", dependencies=[Depends(faculty_only)])
def reset_demo() -> dict[str, Any]:
    with get_connection() as conn:
        init_schema(conn)
        counts = seed_database(conn, seed=42, force=True)
        widen_demo_data(conn)
        ensure_demo_practice(conn)
        with conn:
            # Their accounts went with the old students, so they can sign up again.
            conn.execute("DELETE FROM signup_requests WHERE role = 'student' AND status = 'approved'")
        ensure_accounts(conn)
    _bump_data_version()
    return {"status": "reset", "counts": counts}


class Website(StaticFiles):
    """The built pages. Files under assets have a new name on every build, so only those may be kept by browsers."""

    async def get_response(self, path: str, scope: Any) -> Response:
        response = await super().get_response(path, scope)
        lasting = Path(path).parts[:1] == ("assets",) and response.status_code in (200, 304)
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable" if lasting else "no-cache"
        return response


# Last, so every /api address is matched first. When hosted, this one server is the whole site.
WEBSITE = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if WEBSITE.is_dir():
    app.mount("/", Website(directory=WEBSITE, html=True), name="website")

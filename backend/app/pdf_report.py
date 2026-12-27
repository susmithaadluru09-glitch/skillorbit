"""Pure-Python PDF 1.4 generator for SkillOrbit Student Skill Reports."""

from __future__ import annotations

import textwrap
from typing import Any


def _escape_pdf_text(text: str) -> str:
    # Keep ASCII-safe Latin text for standard PDF Type1 fonts
    safe = text.encode("latin-1", errors="replace").decode("latin-1")
    return safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build_student_report_pdf(payload: dict[str, Any]) -> bytes:
    """Render a multi-page PDF 1.4 skill report from the computed student dashboard payload."""
    student = payload["student"]
    active_match = payload["active_role_match"]
    lines: list[tuple[str, int, str]] = []  # (font_tag F1/F2, font_size, text)

    def add_heading(title: str) -> None:
        lines.append(("F2", 13, ""))
        lines.append(("F2", 13, title))

    def add_line(text: str, size: int = 10, font: str = "F1", width: int = 88) -> None:
        if not text:
            lines.append((font, size, ""))
            return
        for wrapped in textwrap.wrap(text, width=width) or [""]:
            lines.append((font, size, wrapped))

    lines.append(("F2", 18, "SkillOrbit - Student Skill & Career Report"))
    add_line(
        f"Student: {student['name']} ({student['id']}) | Program: {student['program']} | Sem {student['semester']}",
        size=10,
    )
    add_line(
        f"Target Role: {active_match['role_name']} ({active_match['match_pct']:.1f}% match) | "
        f"Snapshot: {payload['reference_date']} | Synthetic Demo Data",
        size=10,
    )

    add_heading("1. Summary & Support Status")
    recorded = sum(1 for s in payload["skills"] if s["has_data"])
    add_line(
        f"Assessed Skills: {recorded} / {len(payload['skills'])} | "
        f"Role Gaps: {len(payload['gaps'])} | "
        f"Learning Path: {len(payload['learning_path'])} steps ({payload['total_path_hours']}h total)"
    )
    if payload["support_flags"]:
        for fl in payload["support_flags"]:
            add_line(f"Alert [{fl['severity'].upper()}]: {fl['rule']} - {fl['detail']}")
    else:
        add_line("Support Status: On track (no risk rules triggered).")

    add_heading("2. Category Proficiency Breakdown")
    for cat in payload["category_radar"]:
        score = "No data" if cat["proficiency"] is None else f"{cat['proficiency']:.1f} / 100"
        add_line(
            f"- {cat['category']}: {score} "
            f"({cat['assessed']} of {cat['total']} skills assessed, role average target {cat['target']:.0f})"
        )

    add_heading("3. Top Strengths")
    if payload["strengths"]:
        for st in payload["strengths"][:6]:
            add_line(
                f"- {st['skill_name']} ({st['category']}): {st['proficiency']:.1f}/100 ({st['confidence']} confidence)"
            )
    else:
        add_line("- No strengths >= 70 recorded yet.")

    add_heading(f"4. Priority Gaps for {active_match['role_name']}")
    if payload["gaps"]:
        for gp in payload["gaps"][:10]:
            score_lbl = "No data" if gp["confidence"] == "None" else f"{gp['proficiency']:.1f}"
            add_line(
                f"- {gp['skill_name']}: current {score_lbl} vs target {gp['required_level']:.0f} "
                f"(gap {gp['gap']:.1f} pts, weight {gp['weight']:.1f}x)"
            )
    else:
        add_line("- All required skills for this target role are met.")

    add_heading("5. Ordered Learning Path (Topological Prerequisite Order)")
    if payload["learning_path"]:
        for step in payload["learning_path"]:
            cur_lbl = (
                f"{step['current_proficiency']:.0f}/100"
                if step["has_data"] and step["current_proficiency"] is not None
                else "No data"
            )
            add_line(
                f"Step {step['step']:02d}: {step['skill_name']} [{cur_lbl} -> {step['required_level']:.0f}] "
                f"({step['estimated_hours']}h, {step['resource_level']})",
                font="F2",
                size=10,
            )
            add_line(f"Resource: {step['resource_title']} ({step['resource_url']})", size=9)
            add_line(f"Why: {step['reason']}", size=9, width=94)
    else:
        add_line("- No pending learning path steps.")
    for item in payload["awaiting_assessment"]:
        add_line(f"Completed, waiting for an assessment: {item['skill_name']} (target {item['required_level']:.0f})")

    add_heading("6. All 8 Career Role Matches")
    for rm in payload["role_matches"]:
        add_line(
            f"- {rm['role_name']}: {rm['match_pct']:.1f}% match "
            f"({len(rm['met_skills'])} met, {len(rm['missing_skills'])} missing)"
        )

    # Paginate cleanly into US Letter pages (612 x 792 pt)
    pages_cmds: list[str] = []
    y = 752
    cmds: list[str] = ["BT"]

    for font_tag, size, text in lines:
        leading = size + 5
        if y - leading < 52:
            cmds.append("ET")
            pages_cmds.append("\n".join(cmds))
            y = 752
            cmds = ["BT"]
        if text:
            cmds.append(f"/{font_tag} {size} Tf 1 0 0 1 48 {y} Tm ({_escape_pdf_text(text)}) Tj")
        y -= leading

    cmds.append("ET")
    pages_cmds.append("\n".join(cmds))

    # Build PDF objects
    # 1: Catalog, 2: Pages, 3: F1 Helvetica, 4: F2 Helvetica-Bold, then Page+Content pairs
    objects: list[bytes] = []
    num_pages = len(pages_cmds)
    page_obj_ids = [5 + i * 2 for i in range(num_pages)]

    objects.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    kids_str = " ".join(f"{pid} 0 R" for pid in page_obj_ids)
    objects.append(f"2 0 obj\n<< /Type /Pages /Kids [{kids_str}] /Count {num_pages} >>\nendobj\n".encode("ascii"))
    objects.append(b"3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n")
    objects.append(b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n")

    for i, stream_text in enumerate(pages_cmds):
        page_id = 5 + i * 2
        content_id = page_id + 1
        stream_bytes = stream_text.encode("latin-1", errors="replace")
        objects.append(
            f"{page_id} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {content_id} 0 R >>\nendobj\n".encode("ascii")
        )
        objects.append(
            f"{content_id} 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
            + stream_bytes
            + b"\nendstream\nendobj\n"
        )

    out = bytearray(b"%PDF-1.4\n")
    offsets: list[int] = [0]
    for obj in objects:
        offsets.append(len(out))
        out.extend(obj)

    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    out.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return bytes(out)

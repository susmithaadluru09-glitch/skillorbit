"""Deterministic data-grounded chat mentor that answers solely from the student's own SkillOrbit data (no API key required)."""

from __future__ import annotations

import re
from typing import Any

from app.resume_parser import SKILL_KEYWORDS


# Whole-phrase patterns: a stray "next" or the "hi" inside "which" must not count as a question about the record.
INTENTS: dict[str, re.Pattern[str]] = {
    name: re.compile(pattern)
    for name, pattern in {
        "path": (
            r"\blearning path\b|\bnext (?:steps?|skills?|courses?)\b|\bstudy (?:plan|next|first)\b"
            r"|\bwhat (?:should|do|can|must) i (?:learn|study|do|focus on|work on|start with)"
            r"(?: next| first| now| today| this week)?\s*[?.!]*$"
            r"|\bhow (?:many hours|long)\b.*\b(?:path|left|remaining|finish|study)\b"
            r"|\b(?:recommended|recommendations?|recommend)\b.*\b(?:me|my|skills?|courses?|steps?|path)\b"
        ),
        "gaps": r"\b(?:my|biggest|largest|skill|role|top) gaps?\b|\bgaps do i\b|\bmissing skills?\b|\bskills?\b.*\bmissing\b"
        r"|\bmy weak\w*|\bweakest (?:skills?|areas?)\b|\b(?:should|need to|can) i? ?improve\b|\bam i (?:weak|lacking)\b",
        "strengths": r"\bmy (?:\w+ )?strengths?\b|\bmy (?:best|strongest|top)\b|\b(?:best|strongest|top) skills?\b"
        r"|\bam i (?:good|best|strong|strongest)\b|\bhave i mastered\b",
        "roles": r"\b(?:career|role|job)s?\b.*\b(?:match|fits?|suits?|ready|me|my|i)\b"
        r"|\b(?:match|fit|suited|my target|my)\b.*\b(?:career|role|job)s?\b|\bmy match\b",
        "progress": r"\bmy (?:\w+ )?(?:progress|scores?|trend|history)\b|\b(?:am|have) i improv(?:ing|ed)\b|\bhow am i doing\b",
        "flags": r"\bsupport flags?\b|\bmy (?:flags?|risks?|alerts?|warnings?)\b|\bam i (?:at risk|flagged|on track)\b",
        "summary": r"\b(?:my|show|give me an?) (?:summary|overview|profile|data|records?|skills)\b|^(?:hi|hello|hey|help)\s*[?.!]*$|^(?:summary|overview)\b",
    }.items()
}

CATEGORY_WORDS: dict[str, str] = {
    "Web & Frontend": r"web|front-?end",
    "Backend & Data": r"back-?end|database|api",
    "Data & ML": r"machine learning|ml|ai|data science",
    "Cloud & DevOps": r"cloud|devops",
    "Product & Analytics": r"product|analytics",
    "Programming & CS": r"programming|coding|computer science",
}

COHORT_WORDS = re.compile(
    r"\b(?:other|another|every|all|which) students?\b|\bclassmates?\b|\b(?:class|cohort) (?:average|rank\w*)\b"
    r"|\beveryone else\b|\b(?:topper|rank \w+ in (?:the )?class)\b"
)


def _mentions_other_student(q: str, own_name: str, other_names: list[str]) -> str | None:
    """Return the other student's name when a question is about somebody else."""
    q_low = q.lower().replace("\u2019", "'")
    own_first = own_name.split()[0].lower()
    for name in other_names:
        if re.search(rf"\b{re.escape(name.lower())}\b", q_low):
            return name
    for first in {n.split()[0] for n in other_names}:
        # A first name counts in the possessive, or capitalised after a word that introduces a person.
        if first.lower() == own_first:
            continue
        if re.search(rf"\b{re.escape(first.lower())}'s\b", q_low) or re.search(
            rf"\b(?:than|about|with|is|does|did|has|and|to|vs) {re.escape(first)}\b", q
        ):
            return first
    return None


def _match_skill(q_low: str, skills: list[dict[str, Any]]) -> dict[str, Any] | None:
    for sk in skills:
        if sk["skill_name"].lower() in q_low:
            return sk
    for sk in skills:
        plain_id = re.escape(sk["skill_id"].replace("_", " "))
        if re.search(rf"\b{plain_id}\b", q_low) or any(
            re.search(p, q_low, flags=re.IGNORECASE) for p in SKILL_KEYWORDS.get(sk["skill_id"], [])
        ):
            return sk
    return None


def answer_student_mentor_query(
    message: str,
    payload: dict[str, Any],
    other_names: list[str] | None = None,
) -> dict[str, Any]:
    """Answer only from the active student's computed dashboard payload; refuse unrelated or cross-student queries."""
    q = message.strip()
    q_low = q.lower()
    student = payload["student"]
    active_match = payload["active_role_match"]
    skills = payload["skills"]
    learning_path = payload["learning_path"]
    strengths = payload["strengths"]
    gaps = payload["gaps"]
    progress = payload["progress_over_time"]
    flags = payload["support_flags"]

    if not q:
        return {
            "reply": (
                f"Ask a question about {student['name']} ({student['id']})'s skills, "
                f"target role match ({active_match['match_pct']:.1f}%), gaps, or learning path."
            ),
            "grounded_facts": [f"Student: {student['id']}", f"Role match: {active_match['match_pct']:.1f}%"],
            "out_of_scope": False,
            "used_llm": False,
        }

    # Block queries asking about another student ID
    other_ids = re.findall(r"\bstu-\d+\b", q_low)
    for oid in other_ids:
        if oid.upper() != student["id"].upper():
            return {
                "reply": (
                    f"I can only answer from {student['name']} ({student['id']})'s own records. "
                    f"I cannot access or compare data for {oid.upper()}."
                ),
                "grounded_facts": [f"Scoped student: {student['id']}"],
                "out_of_scope": True,
                "used_llm": False,
            }

    other = _mentions_other_student(q, student["name"], other_names or [])
    if other or COHORT_WORDS.search(q_low):
        return {
            "reply": (
                f"I can only answer from {student['name']} ({student['id']})'s own records, "
                f"so I can't discuss {other or 'other students'}."
            ),
            "grounded_facts": [f"Scoped student: {student['id']}"],
            "out_of_scope": True,
            "used_llm": False,
        }

    intent = next((name for name, pattern in INTENTS.items() if pattern.search(q_low)), None)

    category = next(
        (c for c, words in CATEGORY_WORDS.items() if re.search(rf"\b(?:{words})\b[\w\s-]*\bskills?\b", q_low)), None
    )
    if category:
        in_cat = [s for s in skills if s["category"] == category]
        known = sorted((s for s in in_cat if s["has_data"]), key=lambda s: s["proficiency"], reverse=True)
        listed = [f"{s['skill_name']} ({s['proficiency']:.0f}/100)" for s in known]
        return {
            "reply": (
                f"You have scores for {len(known)} of {len(in_cat)} {category} skills"
                + (f": {', '.join(listed)}." if listed else ". None of them has been assessed yet.")
            ),
            "grounded_facts": listed or [f"{category}: no data"],
            "out_of_scope": False,
            "used_llm": False,
        }

    matched_skill = _match_skill(q_low, skills)
    if matched_skill and intent != "path":
        score_str = f"{matched_skill['proficiency']:.1f}/100" if matched_skill["has_data"] else "No data"
        path_item = next((p for p in learning_path if p["skill_id"] == matched_skill["skill_id"]), None)
        facts = [
            f"{matched_skill['skill_name']}: {score_str}",
            f"Confidence: {matched_skill['confidence']}",
            f"Evidence count: {matched_skill['evidence_count']}",
        ]
        parts = [
            f"Your recorded {matched_skill['skill_name']} ({matched_skill['category']}) proficiency is {score_str} "
            f"with {matched_skill['confidence']} confidence across {matched_skill['evidence_count']} evidence record(s)."
        ]
        if matched_skill["has_data"]:
            sources = []
            if matched_skill["assessment_avg"] is not None:
                sources.append(f"assessments avg {matched_skill['assessment_avg']:.1f}")
            if matched_skill["project_avg"] is not None:
                sources.append(f"projects avg {matched_skill['project_avg']:.1f}")
            if matched_skill["course_avg"] is not None:
                sources.append(f"courses avg {matched_skill['course_avg']:.1f}")
            if sources:
                parts.append(f"Source breakdown: {', '.join(sources)}.")
        if path_item:
            facts.append(f"Learning Path Step {path_item['step']}: {path_item['estimated_hours']}h")
            parts.append(f"In your current learning path: Step {path_item['step']} — {path_item['reason']}")
        return {
            "reply": " ".join(parts),
            "grounded_facts": facts,
            "out_of_scope": False,
            "used_llm": False,
        }

    # Intent: Next steps / Learning path / Why recommended
    if intent == "path":
        if not learning_path:
            return {
                "reply": (
                    f"You have completed all required skill targets for {active_match['role_name']} "
                    f"({active_match['match_pct']:.1f}% match). Switch target roles to explore new paths."
                ),
                "grounded_facts": [f"Active role: {active_match['role_name']}", "Pending steps: 0"],
                "out_of_scope": False,
                "used_llm": False,
            }
        top_steps = learning_path[:3]
        lines = [
            f"Your ordered learning path for {active_match['role_name']} has {len(learning_path)} step(s) "
            f"totaling {payload['total_path_hours']}h:"
        ]
        facts = [
            f"Active role: {active_match['role_name']} ({active_match['match_pct']:.1f}%)",
            f"Total path hours: {payload['total_path_hours']}h",
        ]
        for st in top_steps:
            cur_s = f"{st['current_proficiency']:.0f}/100" if st["has_data"] and st["current_proficiency"] is not None else "No data"
            lines.append(
                f"Step {st['step']}: {st['skill_name']} (currently {cur_s}, target {st['required_level']:.0f}, "
                f"{st['estimated_hours']}h via '{st['resource_title']}'). {st['reason']}"
            )
            facts.append(f"Step {st['step']}: {st['skill_name']} ({cur_s})")
        return {
            "reply": " ".join(lines),
            "grounded_facts": facts,
            "out_of_scope": False,
            "used_llm": False,
        }

    # Intent: Gaps / Missing skills
    if intent == "gaps":
        if not gaps:
            return {
                "reply": f"You currently have 0 skill gaps for {active_match['role_name']}.",
                "grounded_facts": [f"Role: {active_match['role_name']}", "Gaps: 0"],
                "out_of_scope": False,
                "used_llm": False,
            }
        top_gaps = gaps[:4]
        gap_strs = []
        for g in top_gaps:
            score_lbl = "No data" if g["confidence"] == "None" else f"{g['proficiency']:.0f}"
            gap_strs.append(f"{g['skill_name']} ({score_lbl}/{g['required_level']:.0f}, gap -{g['gap']:.0f})")
        return {
            "reply": (
                f"For {active_match['role_name']} ({active_match['match_pct']:.1f}% match), you have "
                f"{len(gaps)} gap(s). Highest-priority gaps: {'; '.join(gap_strs)}."
            ),
            "grounded_facts": [f"Gap count: {len(gaps)}"] + gap_strs,
            "out_of_scope": False,
            "used_llm": False,
        }

    # Intent: Strengths
    if intent == "strengths":
        if not strengths:
            return {
                "reply": f"{student['name']} has no skills scored >= 70/100 on record yet.",
                "grounded_facts": ["Strengths >= 70: 0"],
                "out_of_scope": False,
                "used_llm": False,
            }
        s_list = [f"{s['skill_name']} ({s['proficiency']:.1f}/100)" for s in strengths[:5]]
        return {
            "reply": f"Your strongest recorded skills are: {', '.join(s_list)}.",
            "grounded_facts": s_list,
            "out_of_scope": False,
            "used_llm": False,
        }

    # Intent: Career role matches
    if intent == "roles":
        top3 = payload["role_matches"][:3]
        r_list = [f"{r['role_name']} ({r['match_pct']:.1f}%)" for r in top3]
        return {
            "reply": (
                f"Your active target role is {active_match['role_name']} at {active_match['match_pct']:.1f}% match "
                f"({len(active_match['met_skills'])} met, {len(active_match['missing_skills'])} gaps). "
                f"Your top career matches overall: {', '.join(r_list)}."
            ),
            "grounded_facts": [f"Active match: {active_match['match_pct']:.1f}%"] + r_list,
            "out_of_scope": False,
            "used_llm": False,
        }

    # Intent: Progress over time
    if intent == "progress":
        if not progress:
            return {
                "reply": "No monthly progress timeline is recorded yet for this student.",
                "grounded_facts": ["Monthly timeline entries: 0"],
                "out_of_scope": False,
                "used_llm": False,
            }
        first_p, last_p = progress[0], progress[-1]
        delta = round(last_p["composite_score"] - first_p["composite_score"], 1)
        sign = "+" if delta >= 0 else ""
        return {
            "reply": (
                f"Across {len(progress)} recorded month(s) ({first_p['month']} to {last_p['month']}), "
                f"your composite score moved from {first_p['composite_score']:.1f} to {last_p['composite_score']:.1f} "
                f"({sign}{delta:.1f} pts)."
            ),
            "grounded_facts": [
                f"Start ({first_p['month']}): {first_p['composite_score']:.1f}",
                f"Latest ({last_p['month']}): {last_p['composite_score']:.1f}",
            ],
            "out_of_scope": False,
            "used_llm": False,
        }

    # Intent: Support flags
    if intent == "flags":
        if not flags:
            return {
                "reply": f"{student['name']} is currently on track with 0 active support flags.",
                "grounded_facts": ["Support flags: 0"],
                "out_of_scope": False,
                "used_llm": False,
            }
        f_strs = [f"{fl['rule']} ({fl['severity']}): {fl['detail']}" for fl in flags]
        return {
            "reply": f"{len(flags)} support flag(s) fired on your record: {' '.join(f_strs)}",
            "grounded_facts": [fl["rule"] for fl in flags],
            "out_of_scope": False,
            "used_llm": False,
        }

    # Intent: General summary / greeting
    if intent == "summary":
        recorded = sum(1 for s in skills if s["has_data"])
        next_step = learning_path[0]["skill_name"] if learning_path else "None (all targets met)"
        return {
            "reply": (
                f"Summary for {student['name']} ({student['id']}, {student['program']}, Sem {student['semester']}): "
                f"{recorded}/{len(skills)} skills recorded, {active_match['match_pct']:.1f}% match for {active_match['role_name']}, "
                f"and top recommended next step is {next_step}."
            ),
            "grounded_facts": [
                f"Assessed skills: {recorded}/{len(skills)}",
                f"Active match: {active_match['match_pct']:.1f}%",
                f"Next step: {next_step}",
            ],
            "out_of_scope": False,
            "used_llm": False,
        }

    # Strict refusal for any out-of-scope / non-student-data query
    return {
        "reply": (
            f"I can only answer questions grounded in {student['name']} ({student['id']})'s own SkillOrbit data "
            f"(your skills, gaps, role matches, learning path, monthly progress, and support flags). "
            f"Try asking: 'What should I learn next?', 'What are my biggest gaps?', or 'How is my progress trending?'"
        ),
        "grounded_facts": [f"Scoped to {student['id']} only"],
        "out_of_scope": True,
        "used_llm": False,
    }

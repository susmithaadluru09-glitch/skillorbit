"""Resume text extraction and catalog skill suggestion engine (pure Python, no external keys)."""

from __future__ import annotations

import io
import re
import zipfile
import zlib
import xml.etree.ElementTree as ET
from typing import Any

SKILL_KEYWORDS: dict[str, list[str]] = {
    "python": [r"\bpython\b", r"\bpytest\b", r"\bpydantic\b"],
    "git": [r"\bgit\b", r"\bgithub\b", r"\bgitlab\b", r"\bversion control\b"],
    "dsa": [r"\bdata structures\b", r"\balgorithms\b", r"\bleetcode\b", r"\bgraph traversal\b"],
    "oop": [r"\bobject[- ]oriented\b", r"\boop\b", r"\bdesign patterns\b"],
    "linux": [r"\blinux\b", r"\bbash\b", r"\bshell scripting\b", r"\bubuntu\b"],
    "testing": [r"\bautomated testing\b", r"\bunit tests?\b", r"\bplaywright\b", r"\btdd\b", r"\bpytest\b", r"\bautomated qa\b"],
    "system_design": [r"\bsystem design\b", r"\bdistributed systems\b", r"\bmicroservices\b", r"\bscalability\b"],
    "html_css": [r"\bhtml5?\b", r"\bcss3?\b", r"\btailwind\b", r"\bflexbox\b"],
    "javascript": [r"\bjavascript\b", r"\bes6\b", r"\becmascript\b"],
    "typescript": [r"\btypescript\b", r"\btsx\b"],
    "react": [r"\breact(?:\.js)?\b", r"\bnext\.js\b", r"\breact hooks\b"],
    "accessibility": [r"\bweb accessibility\b", r"\bwcag\b", r"\b(?:wai-)?aria (?:labels?|roles?|attributes?)\b", r"\ba11y\b"],
    "web_perf": [r"\bweb performance\b", r"\blighthouse\b", r"\bcore web vitals\b", r"\bbundle size\b"],
    "threejs": [r"\bthree\.js\b", r"\bwebgl\b", r"\bglsl\b", r"\b3d graphics\b"],
    "sql": [r"\bsql\b", r"\brelational (?:databases?|model(?:l?ing)?)\b"],
    "postgresql": [r"\bpostgresql\b", r"\bpostgres\b"],
    "rest_apis": [r"\brest(?:ful)?\s+apis?\b", r"\bopenapi\b", r"\bswagger\b", r"\bhttp endpoints?\b"],
    "fastapi": [r"\bfastapi\b", r"\buvicorn\b", r"\bstarlette\b"],
    "nodejs": [r"\bnode\.?js\b", r"\bexpress(?:\.js|js| server| framework| api)\b", r"\bnpm\b"],
    "auth_security": [r"\boauth2?\b", r"\bjwt\b", r"\bauthentication\b", r"\bowasp\b", r"\b(?:web|app|application) security\b"],
    "caching": [r"\bredis\b", r"\bcaching\b", r"\bkafka\b", r"\bmessage queues?\b", r"\brabbitmq\b"],
    "statistics": [r"\bstatistics\b", r"\bprobability\b", r"\bhypothesis testing\b", r"\bbayesian\b"],
    "linear_algebra": [r"\blinear algebra\b", r"\bmatrix (?:algebra|multiplication|factori[sz]ation|decomposition)\b", r"\beigenvalues?\b"],
    "pandas": [r"\bpandas\b", r"\bnumpy\b", r"\bdata wrangling\b", r"\bdataframe\b"],
    "data_viz": [r"\bdata visualization\b", r"\bmatplotlib\b", r"\brecharts\b", r"\bseaborn\b", r"\btableau\b"],
    "scikit_learn": [r"\bscikit[- ]learn\b", r"\bsklearn\b", r"\bk-?means\b", r"\brandom forests?\b", r"\b(?:linear|logistic) regression\b"],
    "deep_learning": [r"\bdeep learning\b", r"\bpytorch\b", r"\btensorflow\b", r"\bneural net(?:work)?s?\b"],
    "nlp_llms": [r"\bnlp\b", r"\bllm\b", r"\blarge language models?\b", r"\bhugging ?face\b", r"\btransformer models?\b"],
    "docker": [r"\bdocker\b", r"\bcontaineri[sz](?:ed|ation)\b", r"\bdockerfile\b"],
    "ci_cd": [r"\bci/cd\b", r"\bgithub actions\b", r"\bjenkins\b", r"\bdeployment pipeline\b"],
    "cloud_core": [r"\baws\b", r"\bgcp\b", r"\bazure\b", r"\bcloud infrastructure\b", r"\bterraform\b"],
    "kubernetes": [r"\bkubernetes\b", r"\bk8s\b", r"\bhelm charts?\b"],
    "observability": [r"\bobservability\b", r"\bprometheus\b", r"\bgrafana\b", r"\bopentelemetry\b"],
    "mlops": [r"\bmlops\b", r"\bmodel serving\b", r"\bmlflow\b", r"\bmodel monitoring\b"],
    "product_metrics": [r"\bproduct analytics\b", r"\bkpis?\b", r"\bfunnel analysis\b", r"\b(?:user|customer) retention\b"],
    "ab_testing": [r"\ba/b testing\b", r"\bexperimentation\b", r"\bp-value\b"],
    "etl_pipelines": [r"\betl\b", r"\bdata engineering\b", r"\bairflow\b", r"\bdbt\b", r"\b(?:apache spark|pyspark)\b"],
    "ux_research": [r"\bux design\b", r"\bwireframing\b", r"\bfigma\b", r"\busability\b"],
    "technical_writing": [r"\btechnical documentation\b", r"\bapi docs\b", r"\breadme\b", r"\bdesign doc\b"],
    "agile_delivery": [r"\bagile\b", r"\bscrum\b", r"\bcode reviews?\b", r"\bsprint planning\b"],
}

# "never used Python", "no experience with Docker": a mention that says the skill is missing.
_NEGATION_BEFORE = re.compile(
    r"\b(?:never|no|not(?! only)|without|lack(?:s|ing)?|haven't|hasn't|don't|didn't|cannot|can't)\b(?:\W+\w+){0,5}\W*$",
    re.IGNORECASE,
)
_CLAUSE_BREAK = re.compile(r"[.;:!?\n]|,?\s+but\s+", re.IGNORECASE)

# Every suggestion starts here. A keyword shows a skill was mentioned, not how good somebody is at it.
STARTING_LEVEL = 50.0


def _is_negated(text: str, start: int) -> bool:
    clause = _CLAUSE_BREAK.split(text[max(0, start - 90) : start])[-1]
    return bool(_NEGATION_BEFORE.search(clause.replace("\u2019", "'")))


SAMPLE_RESUME_TEXT = """Maya Lin - Computer Science & Data Engineering Portfolio
Summary: Built production Python and FastAPI microservices backed by PostgreSQL indexing and Docker containers.
Experience:
- Implemented machine learning pipelines with Pandas, NumPy, and scikit-learn (K-means clustering and gradient boosted models).
- Built interactive TypeScript and React dashboards with WCAG accessibility and Recharts visualizations.
- Automated QA with pytest and Playwright E2E tests inside GitHub Actions CI/CD pipelines on Linux servers.
"""


def _extract_pdf_text(raw_bytes: bytes) -> str:
    chunks: list[str] = []
    # Decompress FlateDecode streams if present
    for match in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", raw_bytes, flags=re.DOTALL):
        stream_data = match.group(1)
        try:
            text_part = zlib.decompress(stream_data).decode("latin-1", errors="ignore")
        except zlib.error:
            text_part = stream_data.decode("latin-1", errors="ignore")
        # Only text-showing operators hold readable words; other streams are fonts, images or metadata.
        for array, single in re.findall(r"\[((?:[^\[\]\\]|\\.)*)\]\s*TJ|(\((?:[^()\\]|\\.)*\))\s*(?:Tj|'|\")", text_part):
            if single:
                chunks.append(single[1:-1])
                continue
            line = ""
            for literal, kern in re.findall(r"\(((?:[^()\\]|\\.)*)\)|(-?\d+(?:\.\d+)?)", array):
                # A large negative kern is how PDFs draw the space between two words.
                line += " " if kern and float(kern) < -180 else literal
            chunks.append(line)
    text = re.sub(r"\\([()\\])", r"\1", "\n".join(chunks))
    readable = sum(ch.isalnum() or ch.isspace() for ch in text)
    return text if text and readable / len(text) > 0.6 else ""


def _extract_docx_text(raw_bytes: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
        if "word/document.xml" not in zf.namelist():
            return ""
        xml_bytes = zf.read("word/document.xml")
    root = ET.fromstring(xml_bytes)
    texts = [elem.text for elem in root.iter() if elem.text and elem.tag.endswith("}t")]
    return " ".join(texts)


def extract_resume_text(filename: str, raw_bytes: bytes) -> str:
    lower = filename.lower()
    if lower.endswith(".docx"):
        try:
            return _extract_docx_text(raw_bytes)
        except Exception:
            return raw_bytes.decode("utf-8", errors="ignore")
    if lower.endswith(".pdf"):
        return _extract_pdf_text(raw_bytes)
    try:
        return raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw_bytes.decode("latin-1", errors="ignore")


def suggest_skills_from_resume(
    text: str,
    catalog: dict[str, Any],
    profile: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """Match resume text against catalog skill patterns and return unconfirmed suggestions."""
    clean_text = re.sub(r"\s+", " ", text).strip()
    if not clean_text:
        return []

    suggestions: list[dict[str, Any]] = []
    for sk in catalog["skills"]:
        sid = sk["id"]
        patterns = SKILL_KEYWORDS.get(sid, [re.escape(sk["name"].lower())])
        matched_terms: list[str] = []
        first_span: tuple[int, int] | None = None

        for pat in patterns:
            for m in re.finditer(pat, clean_text, flags=re.IGNORECASE):
                if _is_negated(clean_text, m.start()):
                    continue
                term = m.group(0)
                if term.lower() not in [t.lower() for t in matched_terms]:
                    matched_terms.append(term)
                if first_span is None:
                    first_span = m.span()

        if not matched_terms or first_span is None:
            continue

        start = max(0, first_span[0] - 42)
        end = min(len(clean_text), first_span[1] + 58)
        snippet = ("..." if start > 0 else "") + clean_text[start:end] + ("..." if end < len(clean_text) else "")

        prof_entry = profile.get(sid, {})
        has_data = bool(prof_entry.get("has_data"))
        cur_prof = prof_entry.get("proficiency") if has_data else None
        measured = has_data and prof_entry.get("sources_present") != ["self-reported"]

        suggestions.append(
            {
                "skill_id": sid,
                "skill_name": sk["name"],
                "category": sk["category"],
                "current_proficiency": cur_prof,
                "has_data": has_data,
                "measured": measured,
                "suggested_proficiency": cur_prof if has_data else STARTING_LEVEL,
                "matched_terms": matched_terms[:4],
                "snippet": snippet,
            }
        )

    suggestions.sort(key=lambda s: (s["measured"], -len(s["matched_terms"]), s["skill_name"]))
    return suggestions

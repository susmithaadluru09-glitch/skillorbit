"""Hints for the tutor, and the symbolic check every hint must pass before a student sees it.

With no API key the hint is built from the checked facts of the skill. With a Gemini key, Gemini suggests
hints first. Either way `check_hint` compares the words and claims with the skill's node in the prerequisite
graph; a hint that fails is thrown away and the built-in one is used.
"""

from __future__ import annotations

import os
import re
from datetime import date
from pathlib import Path
from typing import Any

import httpx

from app.knowledge import FACTS, TERMS
from app.mtakt import ANCESTORS

LLM_MODEL = "gemini-3.5-flash-lite"
DAILY_LIMIT = 300
_USED: dict[str, Any] = {"day": None, "count": 0}
# Only words that never change what a fact says. "before", "more" or "one" do, so they are compared.
_STOP = set("a an the is are was be been being it its this that these those of at you your they them their".split())
_NEGATIVE = re.compile(r"\b(?:not|no|never|cannot|nothing|without|none|isn't|aren't|doesn't|don't|can't|won't|must not)\b|n't\b", re.I)


_ASKING = re.compile(r"^(?:what|which|how|where|when|who|can|could|does|do|is|are)\b", re.I)
_SMUGGLED = re.compile(r"\b(?:since|because|given that|as you know|remember|even though|although)\b", re.I)


def _words(text: str) -> list[str]:
    found = re.findall(r"[a-z0-9]+", text.lower())
    return [re.sub(r"(?:ing|ed|es|s)$", "", w) if len(w) > 4 else w for w in found if w not in _STOP]


def _in_order(claim: list[str], fact: list[str]) -> int:
    """How many words of the claim appear in the fact in the same order, so swapped meanings don't match."""
    row = [0] * (len(fact) + 1)
    for word in claim:
        previous = 0
        for j, other in enumerate(fact, 1):
            previous, row[j] = row[j], previous + 1 if word == other else max(row[j], row[j - 1])
    return row[-1]


def _has(term: str, text: str) -> bool:
    return re.search(rf"(?<![\w-]){re.escape(term.lower())}s?(?![\w-])", text.lower()) is not None


def _secrets(question: dict[str, Any]) -> list[str]:
    """Words that would name the right answer, longest first. Words the question or its other options use aren't secret."""
    if question["kind"] == "code":
        return []
    answer = re.sub(r"^(?:a|an|the|as|in|through)\s+", "", question["answer"].lower())
    found = {answer} if len(answer) > 2 else set()
    # The term behind an answer counts too: "a mock" gives away "Replace the service with a mock".
    found |= {t for t in TERMS[question["skill_id"]] if _has(t, question["answer"]) or t in answer}
    shown = " | ".join([question["text"], *question["wrong"]])
    return sorted((f for f in found if not _has(f, shown)), key=len, reverse=True)


def clue(question: dict[str, Any], fact: str) -> str:
    """A fact with the answer blanked out."""
    for secret in _secrets(question):
        fact = re.sub(rf"(?<![\w-]){re.escape(secret)}s?(?![\w-])", "____", fact, flags=re.I)
    return fact


def allowed_skills(skill_id: str) -> set[str]:
    return {skill_id, *ANCESTORS[skill_id]}


def _claims(text: str) -> list[str]:
    """Statements in a hint. Questions are checked separately for terms and hidden statements."""
    parts = re.split(r"(?<=[.!?])\s+", text.strip())
    return [p for p in parts if p and not p.endswith("?")]


def check_hint(text: str, question: dict[str, Any]) -> str | None:
    """Return why a hint is not allowed, or None when everything in it is backed by the graph node."""
    skill_id = question["skill_id"]
    allowed = allowed_skills(skill_id)
    shown = " ".join([question["text"], *question["wrong"]])
    node_text = " ".join([shown, *(f for s in allowed for f in FACTS[s])])
    if any(_has(secret, text) for secret in _secrets(question)):
        return "It gives the answer away."
    own_terms = {t for s in allowed for t in TERMS[s]}
    for other, terms in TERMS.items():
        if other in allowed:
            continue
        for term in terms:
            if term not in own_terms and _has(term, text) and not _has(term, node_text):
                return f"It mentions “{term}”, which belongs to a different skill."
    for code in re.findall(r"`([^`]+)`|\b(\w+\(\))", text):
        piece = (code[0] or code[1]).strip()
        if piece.lower() not in node_text.lower() and piece.lower() not in own_terms:
            return f"It uses “{piece}”, which isn't in this skill's checked material."
    for asked in re.split(r"(?<=[.!?])\s+", text.strip()):
        if asked.endswith("?") and (not _ASKING.match(asked) or _SMUGGLED.search(asked)):
            return "Its question hides a statement that can't be checked."
    facts = [clue(question, f) for s in allowed for f in FACTS[s]]
    ruled_out = {f"“{w}” is not the answer." for w in question["wrong"]}
    for claim in _claims(text):
        if claim in ruled_out:
            continue
        words = _words(claim)
        best = max(facts, key=lambda f: _in_order(words, _words(f)))
        matched = _in_order(words, _words(best))
        # Every word has to come from the fact, and most of the fact has to be there, so nothing is altered or left out.
        if not words or matched < len(words) or matched < 0.6 * len(_words(best)):
            return "It states something the checked facts don't support."
        if bool(_NEGATIVE.search(claim)) != bool(_NEGATIVE.search(best)):
            return "It contradicts a checked fact."
    return None


def template_hint(question: dict[str, Any], level: int) -> str:
    """The built-in hint. Each level gives a little more, and none of them states the answer outright."""
    facts = question["facts"]
    if question["kind"] == "code":
        step = facts[min(level, len(facts)) - 1]
        return f"{step} Which line of your code does this?"
    fact = clue(question, facts[0])
    if level == 1 and any(_has(secret, question["focus"]) for secret in _secrets(question)):
        return "What is the question really describing, and which idea have you met that does that job?"
    if level == 1:
        return f"What do you already know about “{question['focus']}”, and what is the question asking you to decide?"
    if level == 2:
        return f"{fact} How does that apply here?"
    return f"{fact} “{question['wrong'][0]}” is not the answer. Which of the others fits that fact best?"


def _usable(value: str) -> str | None:
    value = value.strip().strip("\"'")
    # A header can only carry plain characters, so anything else can't be a key.
    return value if value and value.isascii() and value.isprintable() else None


def gemini_key() -> str | None:
    """SKILLORBIT_GEMINI_KEY on a host, or the key in backend/.env, read each time so changing it needs no restart.

    A GEMINI_API_KEY set elsewhere on the computer, for other work, is never used.
    """
    if os.getenv("SKILLORBIT_GEMINI_KEY"):
        return _usable(os.environ["SKILLORBIT_GEMINI_KEY"])
    path = Path(os.getenv("SKILLORBIT_ENV_FILE") or Path(__file__).resolve().parent.parent / ".env")
    try:
        lines = path.read_text(encoding="utf-8-sig").splitlines()
    except (OSError, UnicodeDecodeError):
        return None
    for line in lines:
        name, _, value = line.partition("=")
        if name.strip() == "GEMINI_API_KEY":
            return _usable(value)
    return None


def llm_enabled() -> bool:
    return gemini_key() is not None


def ask_gemini(prompt: str, client: httpx.Client | None = None) -> str:
    """Send one prompt and return the text of the reply. Raises httpx.HTTPError when Google refuses or can't be reached."""
    http = client or httpx.Client(timeout=12)
    try:
        reply = http.post(
            "https://generativelanguage.googleapis.com/v1beta/interactions",
            headers={"x-goog-api-key": gemini_key() or "", "Api-Revision": "2026-05-20"},
            # store: false asks Google not to keep the exchange for later retrieval.
            json={"model": LLM_MODEL, "input": prompt, "store": False, "generation_config": {"max_output_tokens": 1000}},
        )
        reply.raise_for_status()
        steps = reply.json().get("steps") or []
    finally:
        if client is None:
            http.close()
    # Thought steps are the model thinking aloud, so only its actual output is read.
    return "\n".join(
        block.get("text", "")
        for step in steps if step.get("type") == "model_output"
        for block in step.get("content") or [] if block.get("type") == "text"
    )


def llm_candidates(question: dict[str, Any], level: int, client: httpx.Client | None = None) -> list[str]:
    """Ask Gemini for hints. Only the question and its facts are sent, never anything about the student."""
    facts = "\n".join(f"- {clue(question, f)}" for f in FACTS[question["skill_id"]])
    options = "" if question["kind"] == "code" else "\nOptions: " + "; ".join(sorted([question["answer"], *question["wrong"]]))
    prompt = (
        f"Question: {question['text']}{options}\n\nChecked facts:\n{facts}\n\n"
        f"Write 3 different hints of strength {level} out of 3, one per line, with no numbering. Each hint repeats "
        "one checked fact word for word, then asks one guiding question that starts with What, Which or How. "
        "Keep any ____ as it is, and never say which option is right."
    )
    try:
        text = ask_gemini(prompt, client)
    except (httpx.HTTPError, ValueError, AttributeError, TypeError):
        return []  # No connection, a refused key or a used-up limit: the built-in hint still works.
    return [line.strip("-* ").strip() for line in text.splitlines() if line.strip()][:3]


def _within_daily_limit() -> bool:
    """Count one request. A public site can be used by anyone, so it can't spend without end."""
    today = date.today()
    if _USED["day"] != today:
        _USED.update(day=today, count=0)
    _USED["count"] += 1
    return _USED["count"] <= DAILY_LIMIT


def make_hint(question: dict[str, Any], level: int, client: httpx.Client | None = None) -> dict[str, Any]:
    rejected = []
    if llm_enabled() and _within_daily_limit():
        for candidate in llm_candidates(question, level, client):
            problem = check_hint(candidate, question)
            if problem is None and len(candidate) <= 400:
                return {"text": candidate, "level": level, "source": "language model", "rejected": rejected}
            rejected.append(problem or "It is too long.")
    return {"text": template_hint(question, level), "level": level, "source": "built in", "rejected": rejected}


def planted_hints() -> list[tuple[str, str, dict[str, Any]]]:
    """Wrong hints made on purpose, to measure the check: (kind of mistake, hint, question)."""
    from app.knowledge import QUESTIONS

    skills = list(FACTS)
    opposites = {
        "faster": "slower", "less": "more", "keeps": "loses", "before": "after", "needs": "forbids", "hides": "shows", "smaller": "larger",
        "always": "rarely", "one": "every", "first": "last", "new": "old", "without": "with", "works": "fails", "adds": "removes",
    }
    planted = []
    for i, skill in enumerate(skills):
        question = QUESTIONS[f"q_{skill}_2"]
        far = next(s for s in skills[i + 7:] + skills if s not in allowed_skills(skill))
        for fact in FACTS[skill][:3]:
            planted.append(("contradicts a fact", f"It is not true that {fact[0].lower()}{fact[1:]}", question))
            words = fact.rstrip(".").split()
            content = [w for w in words if w.lower().strip(",") not in _STOP]
            first, last = words.index(content[0]), len(words) - 1 - words[::-1].index(content[-1])
            swapped = words.copy()
            swapped[first], swapped[last] = swapped[last], swapped[first]
            if [w.lower() for w in swapped] != [w.lower() for w in words]:
                planted.append(("swaps two ideas", " ".join(swapped) + ".", question))
            changed = [opposites.get(w, w) for w in words]
            if changed != words:
                planted.append(("changes one word", " ".join(changed) + ".", question))
        planted.append(("another skill's fact", FACTS[far][0], question))
        planted.append(("made-up function", f"{FACTS[skill][0]} Which part of `auto_solve_{skill}()` do you need?", question))
        planted.append(("hidden statement", f"Since {TERMS[skill][0]} never matters here, which option is left?", question))
    return planted


def key_status() -> str:
    """One sentence on whether the key works. The key itself is never shown."""
    if not llm_enabled():
        return "No key found. Put GEMINI_API_KEY=your-key in backend/.env, on one line, and save the file."
    try:
        ask_gemini("Reply with the word ready.")
    except httpx.HTTPStatusError as exc:
        reasons = {
            400: "Google didn't accept the key or the request.", 401: "Google didn't accept the key. A new key can take a minute to start working.",
            403: "This key isn't allowed to use the Gemini API.", 404: f"The model {LLM_MODEL} isn't available to this key.",
            429: "The key works, but its limit is used up for now.",
        }
        return f"{reasons.get(exc.response.status_code, 'Google could not answer.')} (error {exc.response.status_code}) Built-in hints are used meanwhile."
    except (httpx.HTTPError, ValueError, AttributeError, TypeError):
        return "Couldn't reach Google. Check the internet connection. Built-in hints are used meanwhile."
    return f"The key works. The tutor now asks {LLM_MODEL} for hints."


if __name__ == "__main__":
    print(key_status())

"""MT-AKT at run time: multi-task attentive knowledge tracing, in plain NumPy.

Reads a student's practice in order and predicts, for any skill, the chance they get a question right, along
with three behaviour estimates. `train_mtakt.py` trains the weights; a test checks both versions agree.
"""

from __future__ import annotations

import json
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np

from app.telemetry import PREREQS, SKILL_IDS, soft_signals

MODEL_DIR = Path(__file__).resolve().parent / "model"
D_MODEL = 48
HEADS = 4
FEATURES = 8
MAX_HISTORY = 80
SKILL_INDEX = {s: i for i, s in enumerate(SKILL_IDS)}


def _ancestors(skill: str) -> set[str]:
    found: set[str] = set()
    stack = list(PREREQS[skill])
    while stack:
        current = stack.pop()
        if current not in found:
            found.add(current)
            stack.extend(PREREQS[current])
    return found


ANCESTORS = {s: _ancestors(s) for s in SKILL_IDS}


def relation_table() -> np.ndarray:
    """How a past skill relates to the asked one: 0 the same, 1 it is needed first, 2 it builds on it, 3 unrelated."""
    table = np.full((len(SKILL_IDS), len(SKILL_IDS)), 3, dtype=np.int64)
    for asked, i in SKILL_INDEX.items():
        table[i, i] = 0
        for needed in ANCESTORS[asked]:
            table[i, SKILL_INDEX[needed]] = 1
            table[SKILL_INDEX[needed], i] = 2
    return table


_RELATIONS = relation_table()


def _day(value: str) -> float:
    return datetime.fromisoformat(value).replace(tzinfo=None).timestamp() / 86400


def encode(items: list[dict[str, Any]]) -> dict[str, np.ndarray]:
    signals = [soft_signals(i) for i in items]
    soft = np.array([[v or 0.0 for v in s] for s in signals], dtype=np.float32).reshape(-1, 3)
    known = np.array([[v is not None for v in s] for s in signals], dtype=bool).reshape(-1, 3)
    extra = np.array(
        [[np.log1p(i["attempts"]) / 2, min(i["hints"], 3) / 3, i["solved"]] for i in items], dtype=np.float32
    ).reshape(-1, 3)
    first = _day(items[0]["at"]) if items else 0.0
    return {
        "skill": np.array([SKILL_INDEX[i["skill_id"]] for i in items], dtype=np.int64),
        "level": np.array([i["difficulty"] for i in items], dtype=np.int64),
        "answer": np.array([i["correct"] for i in items], dtype=np.int64),
        "day": np.array([_day(i["at"]) - first for i in items], dtype=np.float32),
        "features": np.concatenate([soft, known[:, :2].astype(np.float32), extra], axis=1),
        "soft": soft,
        "soft_mask": known,
    }


@lru_cache(maxsize=1)
def _weights() -> dict[str, np.ndarray]:
    with np.load(MODEL_DIR / "mtakt.npz") as saved:
        return {k: saved[k] for k in saved.files}


@lru_cache(maxsize=1)
def evaluation() -> dict[str, Any]:
    return json.loads((MODEL_DIR / "evaluation.json").read_text(encoding="utf-8"))


def _linear(w, name, x):
    return x @ w[f"{name}.weight"].T + w[f"{name}.bias"]


def _norm(w, name, x):
    centred = x - x.mean(-1, keepdims=True)
    return centred / np.sqrt((centred**2).mean(-1, keepdims=True) + 1e-5) * w[f"{name}.weight"] + w[f"{name}.bias"]


def _mlp(w, name, x):
    return _linear(w, f"{name}.2", np.maximum(_linear(w, f"{name}.0", x), 0))


def _sigmoid(x):
    return 1 / (1 + np.exp(-x))


def _attend(w, name, query, key, value, gap, relation, allowed):
    def split(x):
        return x.reshape(len(x), HEADS, -1).transpose(1, 0, 2)

    score = split(_linear(w, f"{name}.q", query)) @ split(_linear(w, f"{name}.k", key)).transpose(0, 2, 1)
    score = score / np.sqrt(D_MODEL // HEADS)
    score = score - np.log1p(np.exp(w[f"{name}.decay"]))[:, None, None] * gap + w[f"{name}.relation"][:, relation]
    score = np.where(allowed, score, -1e9)
    weight = np.exp(score - score.max(-1, keepdims=True))
    weight = weight / weight.sum(-1, keepdims=True)
    mixed = (weight @ split(_linear(w, f"{name}.v", value))).transpose(1, 0, 2).reshape(len(query), D_MODEL)
    return _linear(w, f"{name}.o", mixed), weight


def _history(w, d):
    question = w["skill.weight"][d["skill"]] + w["level.weight"][d["level"]]
    done = question + w["answer.weight"][d["answer"]] + _linear(w, "features", d["features"])
    if not len(done):
        return question, done
    gap = np.maximum(d["day"][:, None] - d["day"][None], 0) / 30
    steps = np.arange(len(done))
    mixed, _ = _attend(w, "encoder", done, done, done, gap, _RELATIONS[d["skill"][:, None], d["skill"][None]], steps[:, None] >= steps)
    x = _norm(w, "norm1", done + mixed)
    return question, _norm(w, "norm2", x + _linear(w, "ffn.2", np.maximum(_linear(w, "ffn.0", x), 0)))


def _ask(w, d, question, encoded, skills, levels, gap, allowed):
    asked = w["skill.weight"][skills] + w["level.weight"][levels]
    start = w["start"][None]
    relation = np.concatenate([np.full((len(skills), 1), 3), _RELATIONS[skills[:, None], d["skill"][None]]], axis=1).astype(np.int64)
    gap = np.concatenate([np.zeros((len(skills), 1), dtype=np.float32), gap], axis=1)
    allowed = np.concatenate([np.ones((len(skills), 1), dtype=bool), allowed], axis=1)
    mixed, weight = _attend(
        w, "retriever", asked, np.concatenate([start, question]), np.concatenate([start, encoded]), gap, relation, allowed
    )
    state = _norm(w, "norm3", mixed)
    chance = _sigmoid(_mlp(w, "mastery", np.concatenate([state, asked, state * asked], axis=1)))[:, 0]
    return chance, _sigmoid(_mlp(w, "soft", state)), weight


def replay(items: list[dict[str, Any]]) -> tuple[np.ndarray, np.ndarray]:
    """Predictions for each practised question using only what came before it. Used to check against PyTorch."""
    w, d = _weights(), encode(items)
    question, encoded = _history(w, d)
    steps = np.arange(len(items))
    gap = np.maximum(d["day"][:, None] - d["day"][None], 0) / 30
    chance, soft, _ = _ask(w, d, question, encoded, d["skill"], d["level"], gap, steps[:, None] > steps)
    return chance, soft


def trace(items: list[dict[str, Any]], now: str | None = None) -> dict[str, Any]:
    """The student's state now: chance of success on a medium question in every skill, and three behaviour estimates."""
    items = items[-MAX_HISTORY:]
    w, d = _weights(), encode(items)
    question, encoded = _history(w, d)
    n = len(SKILL_IDS)
    today = max(_day(now), _day(items[-1]["at"])) - _day(items[0]["at"]) if items and now else (d["day"][-1] if items else 0.0)
    gap = np.repeat(((today - d["day"]) / 30)[None], n, axis=0).astype(np.float32)
    chance, soft, weight = _ask(
        w, d, question, encoded, np.arange(n), np.full(n, 2), gap, np.ones((n, len(items)), dtype=bool)
    )
    return {
        "chance": {s: float(chance[i]) for s, i in SKILL_INDEX.items()},
        # Behaviour belongs to the student rather than to one skill, so it is averaged over all of them.
        "soft": dict(zip(("persistence", "decomposition", "velocity"), soft.mean(0).tolist())),
        "attention": {s: weight[:, i, 1:].mean(0).tolist() for s, i in SKILL_INDEX.items()},
    }

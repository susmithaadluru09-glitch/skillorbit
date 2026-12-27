"""Trains MT-AKT (multi-task attentive knowledge tracing) and compares it with simpler models.

    python -m pip install torch        # only needed here; the website itself doesn't use it
    python train_mtakt.py --model mtakt --save      # also: --model bkt, dkt or akt, and --seed 1, 2...
    python train_mtakt.py --summarise

Every learner is simulated, with separate learners for training, tuning and testing. The scores describe how
well each model reads these simulated learners. They are not results on ASSISTments, EdNet or real students.
"""

from __future__ import annotations

import argparse
import json
import math
import random
from pathlib import Path

import numpy as np
import torch
from torch import nn

from app.catalog import ROLES
from app.mtakt import D_MODEL, FEATURES, HEADS, MODEL_DIR, encode, relation_table
from app.telemetry import SKILL_IDS, random_learner

SPLIT = {"train": 2400, "tune": 300, "test": 600}
MAX_LEN = 80


def load(split: str) -> dict[str, torch.Tensor]:
    first = {"train": 0, "tune": 10_000, "test": 20_000}[split]
    roles = [r["id"] for r in ROLES]
    learners = [encode(random_learner(random.Random(f"train-{first + i}"), roles)) for i in range(SPLIT[split])]
    out = {}
    for key, value in learners[0].items():
        shape = (len(learners), MAX_LEN, *value.shape[1:])
        out[key] = np.zeros(shape, dtype=value.dtype)
    mask = np.zeros((len(learners), MAX_LEN), dtype=bool)
    for i, item in enumerate(learners):
        n = len(item["skill"])
        mask[i, :n] = True
        for key, value in item.items():
            out[key][i, :n] = value
    return {**{k: torch.from_numpy(v) for k, v in out.items()}, "mask": torch.from_numpy(mask)}


class Attention(nn.Module):
    """Attention whose weights fade exponentially with the days in between and shift with the graph relation."""

    def __init__(self) -> None:
        super().__init__()
        self.q, self.k, self.v, self.o = (nn.Linear(D_MODEL, D_MODEL) for _ in range(4))
        self.decay = nn.Parameter(torch.linspace(-3.0, 0.5, HEADS))
        self.relation = nn.Parameter(torch.zeros(HEADS, 4))

    def forward(self, query, key, value, gap, relation, allowed):
        b, n, _ = query.shape
        split = lambda x: x.view(b, -1, HEADS, D_MODEL // HEADS).transpose(1, 2)
        score = split(self.q(query)) @ split(self.k(key)).transpose(-1, -2) / math.sqrt(D_MODEL // HEADS)
        score = score - nn.functional.softplus(self.decay).view(1, -1, 1, 1) * gap.unsqueeze(1)
        score = score + self.relation[:, relation].transpose(0, 1)
        weight = score.masked_fill(~allowed.unsqueeze(1), -1e9).softmax(-1)
        return self.o((weight @ split(self.v(value))).transpose(1, 2).reshape(b, n, D_MODEL))


class MTAKT(nn.Module):
    def __init__(self, behaviour: bool = True) -> None:
        super().__init__()
        self.behaviour = behaviour
        self.skill = nn.Embedding(len(SKILL_IDS), D_MODEL)
        self.level = nn.Embedding(4, D_MODEL)
        self.answer = nn.Embedding(2, D_MODEL)
        self.features = nn.Linear(FEATURES, D_MODEL)
        self.start = nn.Parameter(torch.zeros(D_MODEL))
        self.encoder, self.retriever = Attention(), Attention()
        self.norm1, self.norm2, self.norm3 = (nn.LayerNorm(D_MODEL) for _ in range(3))
        self.ffn = nn.Sequential(nn.Linear(D_MODEL, 2 * D_MODEL), nn.ReLU(), nn.Linear(2 * D_MODEL, D_MODEL))
        self.mastery = nn.Sequential(nn.Linear(3 * D_MODEL, D_MODEL), nn.ReLU(), nn.Linear(D_MODEL, 1))
        self.soft = nn.Sequential(nn.Linear(D_MODEL, D_MODEL), nn.ReLU(), nn.Linear(D_MODEL, 3))
        self.drop = nn.Dropout(0.1)
        self.register_buffer("relations", torch.from_numpy(relation_table()), persistent=False)

    def forward(self, d):
        b, n = d["skill"].shape
        question = self.skill(d["skill"]) + self.level(d["level"])
        done = question + self.answer(d["answer"])
        if self.behaviour:
            done = done + self.features(d["features"])
        gap = (d["day"].unsqueeze(2) - d["day"].unsqueeze(1)).clamp(min=0) / 30
        relation = self.relations[d["skill"].unsqueeze(2), d["skill"].unsqueeze(1)]
        steps = torch.arange(n)
        seen = (steps.view(-1, 1) >= steps).expand(b, n, n)
        x = self.norm1(done + self.drop(self.encoder(done, done, done, gap, relation, seen)))
        x = self.norm2(x + self.drop(self.ffn(x)))
        # A learned start entry stands in for "no history yet", so the very first question has something to attend to.
        start = self.start.expand(b, 1, D_MODEL)
        keys, values = torch.cat([start, question], 1), torch.cat([start, x], 1)
        gap = nn.functional.pad(gap, (1, 0))
        relation = nn.functional.pad(relation, (1, 0), value=3)
        before = nn.functional.pad((steps.view(-1, 1) > steps).expand(b, n, n), (1, 0), value=True)
        state = self.norm3(self.drop(self.retriever(question, keys, values, gap, relation, before)))
        return self.mastery(torch.cat([state, question, state * question], -1)).squeeze(-1), self.soft(state)


class DKT(nn.Module):
    """Deep knowledge tracing: an LSTM over right and wrong answers."""

    def __init__(self) -> None:
        super().__init__()
        self.seen = nn.Embedding(2 * len(SKILL_IDS) + 1, 48)
        self.lstm = nn.LSTM(48, 64, batch_first=True)
        self.ask = nn.Embedding(len(SKILL_IDS), 48)
        self.level = nn.Embedding(4, 48)
        self.out = nn.Sequential(nn.Linear(112, 48), nn.ReLU(), nn.Linear(48, 1))

    def forward(self, d):
        code = nn.functional.pad(1 + d["skill"] * 2 + d["answer"], (1, 0))[:, :-1]
        state, _ = self.lstm(self.seen(code))
        return self.out(torch.cat([state, self.ask(d["skill"]) + self.level(d["level"])], -1)).squeeze(-1), None


def bkt(train, test) -> np.ndarray:
    """Classic Bayesian knowledge tracing with one set of parameters per skill, picked by grid search."""
    def run(items, start, learn, guess, slip):
        known, out = start, []
        for y in items:
            out.append(known * (1 - slip) + (1 - known) * guess)
            top, bottom = (known * (1 - slip), out[-1]) if y else (known * slip, 1 - out[-1])
            known = top / bottom
            known += (1 - known) * learn
        return out

    def sequences(data):
        for i in range(len(data["skill"])):
            groups: dict[int, list[int]] = {}
            for t in range(int(data["mask"][i].sum())):
                groups.setdefault(int(data["skill"][i, t]), []).append(t)
            for skill, steps in groups.items():
                yield i, skill, steps, [int(data["answer"][i, t]) for t in steps]

    by_skill: dict[int, list[list[int]]] = {}
    for _, skill, _, answers in sequences(train):
        by_skill.setdefault(skill, []).append(answers)
    grid = [(s, l, g, p) for s in (0.2, 0.4, 0.6, 0.8) for l in (0.02, 0.08, 0.2) for g in (0.15, 0.25, 0.35) for p in (0.05, 0.12, 0.25)]
    best = {}
    for skill, answers in by_skill.items():
        sample = answers[:250]
        y = np.array([v for a in sample for v in a])
        def loss(params):
            p = np.clip([v for a in sample for v in run(a, *params)], 1e-4, 1 - 1e-4)
            return -np.mean(y * np.log(p) + (1 - y) * np.log(1 - p))
        best[skill] = min(grid, key=loss)
    out = np.full(test["skill"].shape, 0.5)
    for i, skill, steps, answers in sequences(test):
        out[i, steps] = run(answers, *best.get(skill, (0.5, 0.1, 0.2, 0.1)))
    return out


def score(prob: np.ndarray, data) -> dict[str, float]:
    from sklearn.metrics import roc_auc_score

    keep = data["mask"].numpy()
    y, p = data["answer"].numpy()[keep], prob[keep]
    return {"auc": round(float(roc_auc_score(y, p)), 3), "rmse": round(float(np.sqrt(np.mean((y - p) ** 2))), 3), "answers": int(len(y))}


def predict(model, data):
    model.eval()
    with torch.no_grad():
        parts = [model({k: v[i:i + 200] for k, v in data.items()}) for i in range(0, len(data["skill"]), 200)]
    soft = torch.cat([p[1] for p in parts]).sigmoid().numpy() if parts[0][1] is not None else None
    return torch.cat([p[0] for p in parts]).sigmoid().numpy(), soft


def fit(model, train, tune, epochs: int, soft_weight: float):
    optimiser = torch.optim.AdamW(model.parameters(), lr=3e-3, weight_decay=1e-3)
    steps = math.ceil(len(train["skill"]) / 64)
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimiser, 4e-3, total_steps=epochs * steps)
    best, kept = 0.0, None
    for epoch in range(epochs):
        model.train()
        for index in torch.randperm(len(train["skill"])).split(64):
            d = {k: v[index] for k, v in train.items()}
            logit, soft = model(d)
            loss = nn.functional.binary_cross_entropy_with_logits(logit[d["mask"]], d["answer"][d["mask"]].float())
            if soft is not None and soft_weight:
                keep = d["soft_mask"] & d["mask"].unsqueeze(-1)
                loss = loss + soft_weight * nn.functional.mse_loss(soft.sigmoid()[keep], d["soft"][keep])
            optimiser.zero_grad()
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimiser.step()
            schedule.step()
        auc = score(predict(model, tune)[0], tune)["auc"]
        print(f"epoch {epoch + 1}: tuning AUC {auc}", flush=True)
        if auc > best:
            best, kept = auc, {k: v.clone() for k, v in model.state_dict().items()}
    model.load_state_dict(kept)
    return model


def summarise() -> None:
    """Average the runs of each model, measure the hint check, and write the table the website shows."""
    from app.hints import check_hint, planted_hints, template_hint
    from app.knowledge import QUESTIONS

    table = []
    for model in ("bkt", "dkt", "akt", "mtakt"):
        runs = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(MODEL_DIR.glob(f"result_{model}_*.json"))]
        row = {"model": model, "runs": len(runs), "answers": runs[0]["answers"]}
        for key in ("auc", "rmse"):
            values = [r[key] for r in runs]
            row[key] = round(float(np.mean(values)), 3)
            row[f"{key}_low"], row[f"{key}_high"] = min(values), max(values)
        table.append(row)
    planted = planted_hints()
    built_in = [(template_hint(q, level), q) for q in QUESTIONS.values() for level in (1, 2, 3)]
    out = {
        "data": "simulated learners", "learners": SPLIT, "models": table,
        "behaviour": {k: runs[0][k] for k in ("persistence", "decomposition", "velocity")},
        "hint_check": {
            "wrong_hints": len(planted), "caught": sum(check_hint(h, q) is not None for _, h, q in planted),
            "built_in_hints": len(built_in), "built_in_passed": sum(check_hint(h, q) is None for h, q in built_in),
        },
    }
    (MODEL_DIR / "evaluation.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(json.dumps(out, indent=1))


def main() -> None:
    args = argparse.ArgumentParser()
    args.add_argument("--model", choices=("bkt", "dkt", "akt", "mtakt"), default="mtakt")
    args.add_argument("--epochs", type=int, default=14)
    args.add_argument("--seed", type=int, default=0)
    args.add_argument("--threads", type=int, default=2)
    args.add_argument("--save", action="store_true", help="write the weights the website uses")
    args.add_argument("--summarise", action="store_true", help="only rebuild the results table")
    opt = args.parse_args()
    if opt.summarise:
        summarise()
        return
    torch.manual_seed(opt.seed)
    torch.set_num_threads(opt.threads)
    train, tune, test = load("train"), load("tune"), load("test")
    soft = None
    if opt.model == "bkt":
        prob = bkt(train, test)
    else:
        model = {"dkt": DKT, "akt": lambda: MTAKT(behaviour=False), "mtakt": MTAKT}[opt.model]()
        fit(model, train, tune, opt.epochs, 6.0 if opt.model == "mtakt" else 0.0)
        prob, soft = predict(model, test)
    result = {"model": opt.model, "seed": opt.seed, **score(prob, test)}
    if opt.model == "mtakt":
        for i, name in enumerate(("persistence", "decomposition", "velocity")):
            keep = (test["soft_mask"][..., i] & test["mask"]).numpy()
            real, guess = test["soft"][..., i].numpy()[keep], soft[..., i][keep]
            usual = train["soft"][..., i][train["soft_mask"][..., i] & train["mask"]].mean().item()
            result[name] = {"rmse": round(float(np.sqrt(np.mean((real - guess) ** 2))), 3),
                            "rmse_guessing_average": round(float(np.sqrt(np.mean((real - usual) ** 2))), 3)}
        if opt.save:
            MODEL_DIR.mkdir(exist_ok=True)
            np.savez_compressed(MODEL_DIR / "mtakt.npz", **{k: v.numpy().astype(np.float32) for k, v in model.state_dict().items()})
    MODEL_DIR.mkdir(exist_ok=True)
    (MODEL_DIR / f"result_{opt.model}_{opt.seed}.json").write_text(json.dumps(result, indent=1), encoding="utf-8")
    print(json.dumps(result))


if __name__ == "__main__":
    main()

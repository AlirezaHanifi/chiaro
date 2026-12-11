"""How a group's look changes from film to film (US5): ordered values, notable shifts, director eras,
and the group's typical look. Every statement carries the numbers that support it (FR-035)."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from itertools import pairwise

import numpy as np

from chiaro.analysis.metrics import DESCRIPTOR_METRICS, REGISTRY
from chiaro.analysis.profile import build_palette

SHIFT_THRESHOLD = 1.0  # in reference-scale units
PALETTE_SHIFT = 0.30  # Hellinger distance between vocabulary histograms
ERA_THRESHOLD = 0.75

_WORDS = {
    "brightness": ("brighter", "darker"),
    "contrast": ("more contrasty", "flatter"),
    "dynamic_range": ("wider in tonal range", "narrower in tonal range"),
    "shadows": ("more shadow-heavy", "less shadow-heavy"),
    "highlights": ("more high-key", "less high-key"),
    "colorfulness": ("more colorful", "less colorful"),
    "saturation": ("more saturated", "less saturated"),
    "warmth": ("warmer", "cooler"),
    "tint": ("more magenta", "greener"),
    "teal_orange": ("more teal-and-orange", "less teal-and-orange"),
    "palette_diversity": ("broader in palette", "narrower in palette"),
}


@dataclass
class Member:
    film_id: int
    title: str
    year: int | None
    directors: list[str]
    values: dict[str, float]  # display units
    hist: np.ndarray | None
    cell_lab: np.ndarray | None


def _fmt(v: float) -> str:
    return f"{v:.1f}"


def word(metric: str, delta: float) -> str:
    up, down = _WORDS.get(metric, (f"higher {metric}", f"lower {metric}"))
    return up if delta > 0 else down


def hellinger(p: np.ndarray, q: np.ndarray) -> float:
    return float(np.sqrt(0.5 * ((np.sqrt(p) - np.sqrt(q)) ** 2).sum()))


def shifts(members: Sequence[Member]) -> list[dict]:
    """Notable changes between consecutive films, largest first."""
    out = []
    for a, b in pairwise(members):
        for metric in DESCRIPTOR_METRICS:
            va, vb = a.values.get(metric), b.values.get(metric)
            if va is None or vb is None:
                continue
            scaled = (vb - va) / REGISTRY[metric].scale
            if abs(scaled) >= SHIFT_THRESHOLD:
                m = REGISTRY[metric]
                out.append(
                    {
                        "from_id": a.film_id,
                        "to_id": b.film_id,
                        "metric": metric,
                        "from_value": round(va, 2),
                        "to_value": round(vb, 2),
                        "delta": round(vb - va, 2),
                        "scaled": round(scaled, 2),
                        "text": f"{b.title} is {word(metric, vb - va)} than {a.title}: {m.name.lower()} "
                        f"{_fmt(va)} → {_fmt(vb)} {m.unit}.",
                    }
                )
        if a.hist is not None and b.hist is not None:
            h = hellinger(a.hist, b.hist)
            if h >= PALETTE_SHIFT:
                out.append(
                    {
                        "from_id": a.film_id,
                        "to_id": b.film_id,
                        "metric": "palette",
                        "from_value": None,
                        "to_value": None,
                        "delta": round(h, 3),
                        "scaled": round(h / PALETTE_SHIFT, 2),
                        "text": f"The palette changes markedly from {a.title} to {b.title} "
                        f"(color-distribution distance {h:.2f} on a 0–1 scale).",
                    }
                )
    out.sort(key=lambda s: -abs(s["scaled"]))
    return out


def eras(members: Sequence[Member]) -> list[dict]:
    """Contiguous runs of films by the same director(s), compared with the rest of the group."""
    runs: list[list[Member]] = []
    for m in members:
        key = tuple(sorted(m.directors))
        if runs and tuple(sorted(runs[-1][0].directors)) == key and key:
            runs[-1].append(m)
        else:
            runs.append([m])
    named = [r for r in runs if r[0].directors]
    if len({tuple(sorted(r[0].directors)) for r in named}) < 2:
        return []
    out = []
    for run in named:
        rest = [m for m in members if m not in run]
        if not rest:
            continue
        traits = []
        for metric in DESCRIPTOR_METRICS:
            mine = [m.values[metric] for m in run if metric in m.values]
            other = [m.values[metric] for m in rest if metric in m.values]
            if not mine or not other:
                continue
            a, b = float(np.mean(mine)), float(np.mean(other))
            scaled = (a - b) / REGISTRY[metric].scale
            if abs(scaled) >= ERA_THRESHOLD:
                traits.append(
                    {
                        "metric": metric,
                        "value": round(a, 2),
                        "others": round(b, 2),
                        "scaled": round(scaled, 2),
                        "text": f"{word(metric, a - b)} ({REGISTRY[metric].name.lower()} {_fmt(a)} vs {_fmt(b)})",
                    }
                )
        traits.sort(key=lambda t: -abs(t["scaled"]))
        who = " & ".join(run[0].directors)
        summary = (
            f"Films directed by {who} are "
            + ", ".join(t["text"] for t in traits[:3])
            + " than the rest of the group."
            if traits
            else f"Films directed by {who} look much like the rest of the group."
        )
        out.append(
            {
                "directors": run[0].directors,
                "film_ids": [m.film_id for m in run],
                "traits": traits[:5],
                "summary": summary,
            }
        )
    return out


def typical_look(members: Sequence[Member]) -> dict:
    vals = {}
    for metric in DESCRIPTOR_METRICS:
        xs = [m.values[metric] for m in members if metric in m.values]
        if xs:
            vals[metric] = {
                "mean": round(float(np.mean(xs)), 2),
                "min": round(float(np.min(xs)), 2),
                "max": round(float(np.max(xs)), 2),
            }
    with_hist = [m for m in members if m.hist is not None and m.cell_lab is not None]
    palette: list[dict] = []
    if with_hist:
        hist = np.concatenate([m.hist for m in with_hist]) / len(with_hist)
        labs = np.concatenate([m.cell_lab for m in with_hist])
        palette = build_palette(labs.astype(np.float64), hist.astype(np.float64))
    return {"values": vals, "palette": palette}

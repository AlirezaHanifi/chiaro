"""Aggregate per-sample measurements into a film profile (research.md R2–R4).

A profile holds film-level values (mean and P10/P50/P90 over kept samples), the vocabulary histogram
and per-cell mean colors, a display palette, a hue distribution, a 12-point brightness arc and a
360-bin time series stored as raw sums so it can be resampled exactly (see `series.py`).
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from chiaro.color import oklab, vocabulary
from chiaro.color.vocabulary import N_CELLS

from .exclusions import Exclusions
from .metrics import SAMPLE_METRICS

SERIES_BINS = 360
ARC_BINS = 12
PALETTE_MAX = 8
STILL_PALETTE = 5
PALETTE_MIN_SHARE = 0.01
PALETTE_MERGE_DE = 0.045


@dataclass
class Profile:
    values: dict[str, dict[str, float]]
    hist: np.ndarray  # (200,)
    cell_lab: np.ndarray  # (200, 3)
    palette: list[dict]
    hue: np.ndarray  # (36,)
    arc: np.ndarray  # (12,)
    series: dict[str, np.ndarray]
    flags: list[str] = field(default_factory=list)


def _weighted_kmeans(
    points: np.ndarray, weights: np.ndarray, k: int, iters: int = 25
) -> tuple[np.ndarray, np.ndarray]:
    """Lloyd's algorithm with weighted farthest-point initialisation (deterministic)."""
    k = min(k, int((weights > 0).sum()))
    if k == 0:
        return np.zeros((0, 3)), np.zeros(0)
    centers = [points[int(np.argmax(weights))]]
    for _ in range(1, k):
        d2 = np.min([((points - c) ** 2).sum(axis=1) for c in centers], axis=0)
        centers.append(points[int(np.argmax(d2 * weights))])
    centers = np.array(centers)
    for _ in range(iters):
        d2 = ((points[:, None, :] - centers[None, :, :]) ** 2).sum(axis=2)
        label = np.argmin(d2, axis=1)
        new = centers.copy()
        for j in range(k):
            w = weights * (label == j)
            if w.sum() > 0:
                new[j] = (points * w[:, None]).sum(axis=0) / w.sum()
        if np.allclose(new, centers, atol=1e-5):
            break
        centers = new
    d2 = ((points[:, None, :] - centers[None, :, :]) ** 2).sum(axis=2)
    label = np.argmin(d2, axis=1)
    mass = np.array([weights[label == j].sum() for j in range(k)])
    return centers, mass


def build_palette(cell_lab: np.ndarray, hist: np.ndarray, k: int = PALETTE_MAX) -> list[dict]:
    """Display palette: weighted k-means over the vocabulary cells, near-duplicates merged."""
    used = hist > 0
    if not used.any():
        return []
    centers, mass = _weighted_kmeans(cell_lab[used].astype(np.float64), hist[used].astype(np.float64), k)
    total = mass.sum() or 1.0
    items = sorted(zip(centers, mass / total, strict=True), key=lambda cm: -cm[1])
    merged: list[list] = []
    for c, m in items:
        for item in merged:
            if np.linalg.norm(item[0] - c) < PALETTE_MERGE_DE:
                item[0] = (item[0] * item[1] + c * m) / (item[1] + m)
                item[1] += m
                break
        else:
            merged.append([c, m])
    merged = [it for it in merged if it[1] >= PALETTE_MIN_SHARE]
    merged.sort(key=lambda it: -it[1])
    return [
        {
            "hex": oklab.lab_to_hex(c),
            "share": round(float(m), 4),
            "name": vocabulary.name_of(c),
            "lab": [round(float(v), 4) for v in c],
        }
        for c, m in merged
    ]


def still_palettes(
    t: np.ndarray,
    hist: np.ndarray,
    keep: np.ndarray,
    cell_lab: np.ndarray,
    times: list[float],
    duration: float,
    count: int = 12,
    k: int = STILL_PALETTE,
) -> list[dict]:
    """A small palette for each still: the kept samples within half a still-segment of its time.

    The window is half of one of the `count` equal runtime segments the stills stand for, each way. A
    window with no kept sample falls back to the nearest kept one. Colors and names come from the
    film's own cell means, so they match the film palette.
    """
    kept = np.flatnonzero(keep)
    if len(kept) == 0 or not times:
        return []
    half = duration / count / 2
    out = []
    for ts in times:
        near = kept[np.abs(t[kept] - ts) <= half]
        if len(near) == 0:
            near = kept[[int(np.argmin(np.abs(t[kept] - ts)))]]
        h = hist[near].astype(np.float64).sum(axis=0)
        swatches = build_palette(cell_lab, h / max(h.sum(), 1e-9), k)
        out.append(
            {
                "t": round(float(ts), 3),
                "palette": [{x: s[x] for x in ("hex", "name", "share")} for s in swatches],
            }
        )
    return out


def cell_means(hist_sum: np.ndarray, lab_sum: np.ndarray) -> np.ndarray:
    """Mean OKLab per cell; empty cells fall back to the canonical cell color."""
    canonical = vocabulary.canonical_lab().astype(np.float64)
    out = canonical.copy()
    ok = hist_sum > 1e-9
    out[ok] = lab_sum[ok] / hist_sum[ok, None]
    return out


def _bin_index(t: np.ndarray, duration: float, bins: int) -> np.ndarray:
    return np.clip((t / max(duration, 1e-6) * bins).astype(np.int64), 0, bins - 1)


def _bin_sum(idx: np.ndarray, data: np.ndarray, bins: int) -> np.ndarray:
    """Sum rows of `data` into `bins` groups; `idx` must be non-decreasing."""
    out = np.zeros((bins, *data.shape[1:]), dtype=np.float64)
    if len(idx):
        uniq, starts = np.unique(idx, return_index=True)
        out[uniq] = np.add.reduceat(data.astype(np.float64), starts, axis=0)
    return out


def build_series(
    s: dict[str, np.ndarray], keep: np.ndarray, duration: float, bins: int = SERIES_BINS
) -> dict:
    """Raw per-bin sums over kept samples, plus total sample counts (kept or not)."""
    idx = _bin_index(s["t"], duration, bins)
    k = keep.astype(np.float64)
    count = np.bincount(idx, weights=k, minlength=bins)
    total = np.bincount(idx, minlength=bins).astype(np.float64)
    metric_sum = np.stack(
        [
            np.bincount(idx, weights=s["metrics"][:, j] * k, minlength=bins)
            for j in range(s["metrics"].shape[1])
        ],
        axis=1,
    )
    hist_sum = _bin_sum(idx[keep], s["hist"][keep], bins)
    lab_sum = _bin_sum(idx[keep], s["lab_sum"][keep], bins)
    return {
        "count": count.astype(np.float32),
        "total": total.astype(np.float32),
        "metric_sum": metric_sum.astype(np.float32),
        "hist_sum": hist_sum.astype(np.float32),
        "lab_sum": lab_sum.astype(np.float32),
    }


def _arc(series: dict, bins: int = ARC_BINS) -> np.ndarray:
    n = len(series["count"])
    group = np.arange(n) * bins // n
    col = SAMPLE_METRICS.index("brightness")
    c = np.bincount(group, weights=series["count"], minlength=bins)
    s = np.bincount(group, weights=series["metric_sum"][:, col], minlength=bins)
    arc = np.full(bins, np.nan)
    ok = c > 0
    arc[ok] = s[ok] / c[ok]
    if ok.any():
        arc = np.interp(np.arange(bins), np.flatnonzero(ok), arc[ok])
    else:
        arc[:] = 0
    return arc.astype(np.float32)


def build(s: dict[str, np.ndarray], ex: Exclusions, duration: float) -> Profile:
    keep = ex.keep
    m = s["metrics"][keep]
    values: dict[str, dict[str, float]] = {}
    for j, key in enumerate(SAMPLE_METRICS):
        col = m[:, j].astype(np.float64)
        p10, p50, p90 = np.percentile(col, (10, 50, 90))
        values[key] = {
            "value": round(float(col.mean()), 3),
            "p10": round(float(p10), 3),
            "p50": round(float(p50), 3),
            "p90": round(float(p90), 3),
        }
    hist_sum = s["hist"][keep].sum(axis=0).astype(np.float64)
    lab_sum = s["lab_sum"][keep].sum(axis=0).astype(np.float64)
    hist = hist_sum / max(hist_sum.sum(), 1e-9)
    nz = hist[hist > 0]
    entropy = float(-(nz * np.log(nz)).sum() / np.log(N_CELLS)) if len(nz) else 0.0
    values["palette_diversity"] = {"value": round(entropy * 100, 3)}
    cl = cell_means(hist_sum, lab_sum)
    series = build_series(s, keep, duration)
    hue = s["hue"][keep].mean(axis=0)
    flags = []
    if values["saturation"]["value"] < 1.2:
        flags.append("monochrome")
    if keep.sum() < 50:
        flags.append("few_samples")
    if ex.credits_start is not None:
        flags.append("credits_detected")
    return Profile(
        values=values,
        hist=hist.astype(np.float32),
        cell_lab=cl.astype(np.float32),
        palette=build_palette(cl, hist),
        hue=(hue / max(hue.sum(), 1e-9)).astype(np.float32),
        arc=_arc(series),
        series=series,
        flags=flags,
    )

"""Shot boundary detection on deep-tier samples (research.md R5).

The change between consecutive samples combines a color term (half the L1 distance between their
vocabulary histograms, 0–1) and a layout term (mean absolute change of a 4×4 grid of mean lightness,
scaled so that a 25-point change counts as 1). A boundary is a local peak that clearly exceeds the
local median change (adaptive to grain, motion and handheld camera), with non-maximum suppression.
At 4 samples/s a detected cut is placed between the two samples, so precision is ±0.125 s.
"""

from __future__ import annotations

import numpy as np

WINDOW_S = 6.0
MIN_GAP_S = 0.5
ABS_THRESHOLD = 0.28
REL_FACTOR = 3.0


def change_signal(hist: np.ndarray, grid: np.ndarray) -> np.ndarray:
    if len(hist) < 2:
        return np.zeros(0, dtype=np.float32)
    color = 0.5 * np.abs(np.diff(hist.astype(np.float32), axis=0)).sum(axis=1)
    layout = np.abs(np.diff(grid.astype(np.float32), axis=0)).mean(axis=1) / 25.0
    return (0.6 * color + 0.4 * np.minimum(layout, 1.5)).astype(np.float32)


def _rolling_median(x: np.ndarray, half: int) -> np.ndarray:
    if len(x) == 0:
        return x
    pad = np.pad(x, half, mode="edge")
    windows = np.lib.stride_tricks.sliding_window_view(pad, 2 * half + 1)
    return np.median(windows, axis=1)


def detect(t: np.ndarray, hist: np.ndarray, grid: np.ndarray, keep: np.ndarray | None = None) -> np.ndarray:
    """Return cut times (seconds)."""
    d = change_signal(hist, grid)
    if len(d) == 0:
        return np.zeros(0)
    step = float(np.median(np.diff(t))) if len(t) > 1 else 0.25
    half = max(2, round(WINDOW_S / step / 2))
    base = _rolling_median(d, half)
    threshold = np.maximum(ABS_THRESHOLD, base * REL_FACTOR + 0.05)
    candidates = np.flatnonzero(d > threshold)
    if keep is not None and len(keep) == len(t):
        # Ignore transitions inside excluded spans (black gaps, credits): both sides must count.
        both = keep[:-1] | keep[1:]
        candidates = candidates[both[candidates]]
    mid = (t[:-1] + t[1:]) / 2
    order = candidates[np.argsort(-d[candidates])]
    chosen: list[int] = []
    for i in order:
        if all(abs(mid[i] - mid[j]) >= MIN_GAP_S for j in chosen):
            chosen.append(int(i))
    return np.sort(mid[chosen]) if chosen else np.zeros(0)


def cut_metrics(cuts: np.ndarray, picture_s: float) -> dict[str, float]:
    if picture_s <= 0:
        return {"cut_rate": 0.0, "shot_length": 0.0}
    rate = len(cuts) / (picture_s / 60.0)
    if len(cuts) >= 2:
        shot = float(np.median(np.diff(cuts)))
    else:
        shot = picture_s
    return {"cut_rate": round(rate, 3), "shot_length": round(shot, 3)}

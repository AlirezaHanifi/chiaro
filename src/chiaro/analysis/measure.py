"""Vectorized per-frame measurement (research.md R2).

For a batch of frames this produces, per frame: the sample metrics of the registry (display units),
lightness percentiles, the 200-cell vocabulary histogram, per-cell OKLab sums, a chroma-weighted hue
histogram, and a 4×4 grid of mean lightness (used by shot detection).
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from chiaro.color import oklab, vocabulary
from chiaro.color.vocabulary import N_CELLS

from .metrics import SAMPLE_METRICS

HUE_BINS = 36
GRID = 4
_COL = {k: i for i, k in enumerate(SAMPLE_METRICS)}

# Black frames: nearly all of the picture is black (research.md R4).
BLACK_MEAN_L = 0.06
BLACK_P95_L = 0.15


@dataclass
class Measurements:
    """Per-sample arrays; rows are frames in presentation order."""

    t: list[np.ndarray] = field(default_factory=list)
    metrics: list[np.ndarray] = field(default_factory=list)  # (n, len(SAMPLE_METRICS)) float32
    aux: list[np.ndarray] = field(default_factory=list)  # (n, 3) float32, L ×100 percentiles
    hist: list[np.ndarray] = field(default_factory=list)  # (n, 200) float32 pixel shares
    lab_sum: list[np.ndarray] = field(default_factory=list)  # (n, 200, 3) float32, sums of OKLab × share
    hue: list[np.ndarray] = field(default_factory=list)  # (n, 36) float32 chroma-weighted shares
    grid: list[np.ndarray] = field(default_factory=list)  # (n, 16) float32 mean L per cell of 4×4 grid

    def add(self, t: np.ndarray, batch: dict[str, np.ndarray]) -> None:
        self.t.append(np.asarray(t, dtype=np.float64))
        for key in ("metrics", "aux", "hist", "lab_sum", "hue", "grid"):
            getattr(self, key).append(batch[key])

    def stack(self) -> dict[str, np.ndarray]:
        if not self.t:
            raise ValueError("no samples measured")
        out = {
            k: np.concatenate(getattr(self, k))
            for k in ("t", "metrics", "aux", "hist", "lab_sum", "hue", "grid")
        }
        order = np.argsort(out["t"], kind="stable")
        out = {k: v[order] for k, v in out.items()}
        out["black"] = (out["metrics"][:, _COL["brightness"]] < BLACK_MEAN_L * 100) & (
            out["aux"][:, 2] < BLACK_P95_L * 100
        )
        return out


def _colorfulness(srgb: np.ndarray) -> np.ndarray:
    """Hasler & Süsstrunk (2003) colorfulness on 0–255 sRGB, per frame."""
    r, g, b = srgb[..., 0], srgb[..., 1], srgb[..., 2]
    rg = r - g
    yb = 0.5 * (r + g) - b
    axes = (1,)
    std = np.sqrt(rg.var(axis=axes) + yb.var(axis=axes))
    mean = np.sqrt(rg.mean(axis=axes) ** 2 + yb.mean(axis=axes) ** 2)
    return std + 0.3 * mean


def _grid_means(L: np.ndarray, h: int, w: int) -> np.ndarray:
    n = L.shape[0]
    hh, ww = h // GRID * GRID, w // GRID * GRID
    img = L.reshape(n, h, w)[:, :hh, :ww]
    return img.reshape(n, GRID, hh // GRID, GRID, ww // GRID).mean(axis=(2, 4)).reshape(n, GRID * GRID)


def measure_batch(frames: np.ndarray) -> dict[str, np.ndarray]:
    """frames: (n, h, w, 3) uint8 sRGB, or float32 linear-light BT.709 in [0, 1] (HDR path)."""
    n, h, w, _ = frames.shape
    px = h * w
    if frames.dtype == np.uint8:
        lin = oklab.srgb8_to_linear(frames.reshape(n, px, 3))
        srgb = frames.reshape(n, px, 3).astype(np.float32)
    else:
        lin = frames.reshape(n, px, 3).astype(np.float32)
        srgb = (oklab.linear_to_srgb(lin) * 255.0).astype(np.float32)
    lab = oklab.linear_to_oklab(lin)
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    C = np.hypot(a, b)
    hue = np.degrees(np.arctan2(b, a)) % 360.0

    pct = np.percentile(L, (5, 50, 95), axis=1).T.astype(np.float32)
    sum_c = C.sum(axis=1)
    to_mask = ((hue >= 35) & (hue <= 85)) | ((hue >= 180) & (hue <= 250))
    metrics = np.empty((n, len(SAMPLE_METRICS)), dtype=np.float32)
    metrics[:, _COL["brightness"]] = L.mean(axis=1) * 100
    metrics[:, _COL["contrast"]] = L.std(axis=1) * 100
    metrics[:, _COL["dynamic_range"]] = (pct[:, 2] - pct[:, 0]) * 100
    metrics[:, _COL["shadows"]] = (L < 0.30).mean(axis=1) * 100
    metrics[:, _COL["highlights"]] = (L > 0.80).mean(axis=1) * 100
    metrics[:, _COL["colorfulness"]] = _colorfulness(srgb)
    metrics[:, _COL["saturation"]] = C.mean(axis=1) * 100
    metrics[:, _COL["warmth"]] = b.mean(axis=1) * 100
    metrics[:, _COL["tint"]] = a.mean(axis=1) * 100
    metrics[:, _COL["teal_orange"]] = (
        np.where(sum_c > 1e-6, (C * to_mask).sum(axis=1) / np.maximum(sum_c, 1e-6), 0) * 100
    )

    cells = vocabulary.assign_lch(L, C, hue).astype(np.int64)
    flat = (cells + (np.arange(n, dtype=np.int64) * N_CELLS)[:, None]).ravel()
    size = n * N_CELLS
    hist = np.bincount(flat, minlength=size).reshape(n, N_CELLS).astype(np.float32) / px
    lab_sum = (
        np.stack(
            [np.bincount(flat, weights=ch.ravel(), minlength=size).reshape(n, N_CELLS) for ch in (L, a, b)],
            axis=-1,
        ).astype(np.float32)
        / px
    )

    hbin = np.minimum((hue // (360 / HUE_BINS)).astype(np.int64), HUE_BINS - 1)
    hflat = (hbin + (np.arange(n, dtype=np.int64) * HUE_BINS)[:, None]).ravel()
    hue_hist = np.bincount(hflat, weights=C.ravel(), minlength=n * HUE_BINS).reshape(n, HUE_BINS)
    hue_hist = (hue_hist / np.maximum(sum_c[:, None], 1e-6)).astype(np.float32)

    return {
        "metrics": metrics,
        "aux": pct * 100,
        "hist": hist,
        "lab_sum": lab_sum,
        "hue": hue_hist,
        "grid": (_grid_means(L, h, w) * 100).astype(np.float32),
    }

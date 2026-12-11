"""Resample a stored 360-bin series to any resolution, exactly (sums are redistributed by overlap)."""

from __future__ import annotations

import numpy as np

from chiaro.color import oklab, vocabulary

from .metrics import SAMPLE_METRICS

STRIP_CELLS = 4
MIN_BINS, MAX_BINS = 12, 720


def overlap_matrix(n_in: int, n_out: int) -> np.ndarray:
    """W[j, i] = fraction of input bin i that falls in output bin j."""
    edges_in = np.linspace(0, 1, n_in + 1)
    edges_out = np.linspace(0, 1, n_out + 1)
    lo = np.maximum(edges_out[:-1, None], edges_in[None, :-1])
    hi = np.minimum(edges_out[1:, None], edges_in[None, 1:])
    return np.clip(hi - lo, 0, None) * n_in


def resample(series: dict[str, np.ndarray], bins: int) -> dict[str, np.ndarray]:
    w = overlap_matrix(len(series["count"]), bins)
    out = {
        "count": w @ series["count"],
        "total": w @ series["total"],
        "metric_sum": w @ series["metric_sum"],
        "hist_sum": w @ series["hist_sum"],
        "lab_sum": np.einsum("ji,ick->jck", w, series["lab_sum"]),
    }
    return out


def to_json(
    series: dict[str, np.ndarray],
    bins: int,
    cell_lab: np.ndarray | None = None,
    metrics: list[str] | None = None,
) -> dict:
    """API shape (contracts/http-api.md): per-bin metric means, top cells per bin, excluded share.

    Strip entries are ``[cell, share]`` pairs; ``cells`` maps each used cell to this film's mean
    color for it (falling back to the canonical vocabulary color).
    """
    bins = int(np.clip(bins, MIN_BINS, MAX_BINS))
    r = resample(series, bins)
    count = r["count"]
    ok = count > 1e-9
    keys = metrics or list(SAMPLE_METRICS)
    values: dict[str, list] = {}
    for key in keys:
        j = SAMPLE_METRICS.index(key)
        col = np.where(ok, r["metric_sum"][:, j] / np.maximum(count, 1e-9), np.nan)
        values[key] = [None if np.isnan(v) else round(float(v), 3) for v in col]
    strip: list[list] = []
    used: set[int] = set()
    for b in range(bins):
        hist = r["hist_sum"][b]
        total = hist.sum()
        if not ok[b] or total <= 0:
            strip.append([])
            continue
        top = [int(c) for c in np.argsort(-hist)[:STRIP_CELLS] if hist[c] > 0]
        used.update(top)
        strip.append([[c, round(float(hist[c] / total), 3)] for c in top])
    canonical = vocabulary.canonical_lab()
    labs = cell_lab if cell_lab is not None else canonical
    ordered = sorted(used)
    hexes = oklab.labs_to_hex(np.array([labs[c] for c in ordered])) if ordered else []
    total = r["total"]
    excluded = np.where(total > 1e-9, 1 - count / np.maximum(total, 1e-9), 0)
    return {
        "bins": bins,
        "metrics": values,
        "strip": strip,
        "cells": {str(c): hx for c, hx in zip(ordered, hexes, strict=True)},
        "excluded": [round(float(v), 3) for v in excluded],
    }


def dominant_colors(series: dict[str, np.ndarray], bins: int) -> list[str | None]:
    """One average color per bin (mean OKLab over kept pixels), for compact strips."""
    r = resample(series, bins)
    out: list[str | None] = []
    for b in range(bins):
        h = r["hist_sum"][b].sum()
        if h <= 1e-9:
            out.append(None)
            continue
        out.append(oklab.lab_to_hex(r["lab_sum"][b].sum(axis=0) / h))
    return out

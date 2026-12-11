"""Film descriptors and similarity (research.md R6).

descriptor = [ √(vocabulary histogram) ÷ √2 ,
               0.50 × metric values ÷ fixed reference scale ÷ √(number of metrics) ,
               0.25 × brightness-arc shape ÷ brightness scale ÷ √(arc bins) ]

so that d² = Hellinger(palettes)² + (0.5 · RMS metric difference)² + (0.25 · RMS arc difference)².
Each block is bounded or measured in "reference scales", so adding a metric or arc bins does not
silently re-weight the others. Every term uses fixed constants, never collection statistics, so a
pair's similarity does not change when other films are added (Constitution III).
Similarity = 100 · exp(−d² / 2σ²): a film that only reorders the same shots scores about 90, two
films a reference scale apart on every measure with half their palette shared about 40, and films
with no colors in common below 15.
"""

from __future__ import annotations

import numpy as np

from chiaro.analysis.metrics import DESCRIPTOR_METRICS, REGISTRY

from .collection import Collection

METRIC_WEIGHT = 0.5
ARC_WEIGHT = 0.25
SIGMA = 0.5
DISTINCT_K = 10

_SCALES = np.array([REGISTRY[k].scale for k in DESCRIPTOR_METRICS], dtype=np.float32)
_BRIGHT_SCALE = REGISTRY["brightness"].scale


def descriptors(hist: np.ndarray, values: np.ndarray, arc: np.ndarray) -> np.ndarray:
    shape = arc - arc.mean(axis=-1, keepdims=True)
    n_metrics, n_arc = values.shape[-1], arc.shape[-1]
    return np.concatenate(
        [
            np.sqrt(np.maximum(hist, 0)) / np.sqrt(2.0),
            METRIC_WEIGHT * values / _SCALES / np.sqrt(n_metrics),
            ARC_WEIGHT * shape / _BRIGHT_SCALE / np.sqrt(n_arc),
        ],
        axis=-1,
    ).astype(np.float32)


def collection_descriptors(c: Collection) -> np.ndarray:
    if "desc" not in c.cache:
        c.cache["desc"] = descriptors(c.hist, c.values, c.arc)
    return c.cache["desc"]


def pairwise_distances(a: np.ndarray, b: np.ndarray | None = None) -> np.ndarray:
    """Euclidean distances between descriptor rows (a with itself when b is None)."""
    a = a.astype(np.float64)
    bb = a if b is None else b.astype(np.float64)
    d2 = np.maximum((a * a).sum(1)[:, None] + (bb * bb).sum(1)[None, :] - 2 * a @ bb.T, 0)
    if b is None:
        np.fill_diagonal(d2, 0)
    return np.sqrt(d2)


def distance_matrix(c: Collection) -> np.ndarray:
    if "dist" not in c.cache:
        c.cache["dist"] = pairwise_distances(collection_descriptors(c))
    return c.cache["dist"]


def to_similarity(d: np.ndarray | float) -> np.ndarray:
    return 100.0 * np.exp(-(np.asarray(d) ** 2) / (2 * SIGMA**2))


def similar(c: Collection, film_id: int, k: int = 8) -> list[tuple[int, float, float]]:
    """[(film_id, similarity 0–100, distance)] most similar first, excluding the film itself."""
    i = c.index(film_id)
    if i is None or len(c) < 2:
        return []
    d = distance_matrix(c)[i]
    order = [j for j in np.argsort(d) if j != i][:k]
    return [(int(c.film_ids[j]), round(float(to_similarity(d[j])), 1), round(float(d[j]), 4)) for j in order]


def pairwise(c: Collection, film_ids: list[int]) -> list[list[float | None]]:
    idx = [c.index(f) for f in film_ids]
    d = distance_matrix(c) if len(c) else np.zeros((0, 0))
    out: list[list[float | None]] = []
    for i in idx:
        row: list[float | None] = []
        for j in idx:
            row.append(None if i is None or j is None else round(float(to_similarity(d[i, j])), 1))
        out.append(row)
    return out


def distinctiveness_of(d: np.ndarray) -> np.ndarray:
    """Distinctiveness (0-100) for each row of a distance matrix; see `distinctiveness`."""
    n = len(d)
    if n < 2:
        return np.zeros(n)
    d = d.copy()
    np.fill_diagonal(d, np.inf)
    k = min(DISTINCT_K, n - 1)
    nearest = np.sort(d, axis=1)[:, :k]
    return 100.0 - to_similarity(nearest).mean(axis=1)


def distinctiveness(c: Collection) -> np.ndarray:
    """0–100: 100 minus the mean similarity to the K nearest other films (higher = more unlike the rest).

    Averaging similarities, not distances, keeps one close twin meaningful: the similarity of the
    mean distance collapsed to 0 whenever a few of the K neighbours were far away, which scored
    every film in a small or varied collection as 100.
    """
    if "distinct" not in c.cache:
        c.cache["distinct"] = distinctiveness_of(distance_matrix(c))
    return c.cache["distinct"]


def explain(c: Collection, a: int, b: int, top: int = 3) -> list[dict]:
    """Which measured traits differ most between two films (in reference-scale units)."""
    i, j = c.index(a), c.index(b)
    if i is None or j is None:
        return []
    diff = (c.values[j] - c.values[i]) / _SCALES
    order = np.argsort(-np.abs(diff))[:top]
    return [{"metric": DESCRIPTOR_METRICS[k], "delta": round(float(c.values[j, k] - c.values[i, k]), 2),
             "scaled": round(float(diff[k]), 2)} for k in order]  # fmt: skip

"""Moods: NMF in plain NumPy recovers planted components, deterministically and quickly."""

import time

import numpy as np

from chiaro.analysis import moods


def _planted(n=200, m=200, seed=0):
    rng = np.random.default_rng(seed)
    h = np.zeros((3, m))
    for k, cells in enumerate(([3, 4, 5], [60, 61], [150, 151, 152])):
        h[k, cells] = rng.uniform(0.5, 1.0, len(cells))
        h[k] /= h[k].sum()
    w = np.zeros((n, 3))
    w[: n // 2, 0] = 1  # first half: mood 0
    w[n // 2 : 3 * n // 4, 1] = 1
    w[3 * n // 4 :, 2] = 1
    return w @ h, h


def test_nmf_recovers_planted_components():
    v, h = _planted()
    t0 = time.perf_counter()
    _, got = moods.nmf(v, 3)
    assert time.perf_counter() - t0 < 1.0
    got = got / got.sum(axis=1, keepdims=True)
    for row in h:  # each true component has a near-identical recovered one
        cos = got @ row / (np.linalg.norm(got, axis=1) * np.linalg.norm(row))
        assert cos.max() > 0.98


def test_nmf_is_deterministic_and_nonnegative():
    v, _ = _planted()
    w1, h1 = moods.nmf(v, 4)
    w2, h2 = moods.nmf(v, 4)
    assert np.array_equal(w1, w2) and np.array_equal(h1, h2)
    assert w1.min() >= 0 and h1.min() >= 0
    assert np.linalg.norm(v - w1 @ h1) < 0.1 * np.linalg.norm(v)


def test_merge_alike_folds_duplicates_and_drops_empty_rows():
    a = np.zeros(10)
    a[:3] = 1
    b = a * 2
    c = np.zeros(10)
    c[7:] = 1
    merged = moods._merge_alike(np.array([a, b, c, np.zeros(10)]))
    assert len(merged) == 2


def test_same_named_moods_are_told_apart_by_lightness():
    from chiaro.analysis.moods import _tell_apart

    moods = [{"name": "azure & cyan"}, {"name": "orange & black"}, {"name": "azure & cyan"}]
    _tell_apart(moods, [0.8, 0.3, 0.2])
    assert [m["name"] for m in moods] == ["light azure & cyan", "orange & black", "dark azure & cyan"]

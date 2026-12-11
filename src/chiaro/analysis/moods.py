"""Recurring color moods: a film's colors over time factored into a few recurring palettes.

The per-bin vocabulary histograms (kept samples only) form a non-negative matrix V (bins × 200
cells). NMF splits it into K moods: each mood is a distribution over the vocabulary (a row of H) and
a weight per bin (a column of W). Everything uses only this film's own data and the fixed vocabulary,
so a film's moods never depend on the rest of the collection (Constitution III).

NMF is plain NumPy: NNDSVD initialisation (deterministic, no random seed) and multiplicative updates.
"""

from __future__ import annotations

import numpy as np

from chiaro.color import vocabulary

from . import profile, series

MOOD_BINS = 200
MOOD_K = 5
MOOD_PALETTE = 5
MIN_SHARE = 4.0  # percent of picture time; moods below this are dropped
MERGE_COSINE = 0.9  # moods whose vocabulary distributions are this alike are one mood
MIN_CHROMATIC_SHARE = 0.10  # a hue leads a mood's name when it holds this share of its weighted colors
CHROMA_FLOOR = 0.05  # a neutral cell still counts this much (vs 1.05 for the most chromatic cell)
_EPS = 1e-9


def chroma_weights() -> np.ndarray:
    """Fixed per-cell weight (200,): moods separate by hue character, not by how dark the film is."""
    lab = vocabulary.canonical_lab().astype(np.float64)
    chroma = np.hypot(lab[:, 1], lab[:, 2])
    return CHROMA_FLOOR + chroma / chroma.max()


def nndsvd(v: np.ndarray, k: int) -> tuple[np.ndarray, np.ndarray]:
    """Non-negative double SVD initialisation (Boutsidis & Gallopoulos): deterministic W, H."""
    u, s, vt = np.linalg.svd(v, full_matrices=False)
    k = min(k, len(s))
    w = np.zeros((v.shape[0], k))
    h = np.zeros((k, v.shape[1]))
    w[:, 0] = np.sqrt(s[0]) * np.abs(u[:, 0])
    h[0] = np.sqrt(s[0]) * np.abs(vt[0])
    for j in range(1, k):
        x, y = u[:, j], vt[j]
        xp, xn = np.maximum(x, 0), np.maximum(-x, 0)
        yp, yn = np.maximum(y, 0), np.maximum(-y, 0)
        pos = np.linalg.norm(xp) * np.linalg.norm(yp)
        neg = np.linalg.norm(xn) * np.linalg.norm(yn)
        if pos >= neg:
            ux, vy, m = xp, yp, pos
        else:
            ux, vy, m = xn, yn, neg
        nx, ny = np.linalg.norm(ux), np.linalg.norm(vy)
        if nx < _EPS or ny < _EPS:
            continue
        scale = np.sqrt(s[j] * m)
        w[:, j] = scale * ux / nx
        h[j] = scale * vy / ny
    return w, h


def nmf(v: np.ndarray, k: int, iters: int = 200) -> tuple[np.ndarray, np.ndarray]:
    """V (n × m, non-negative) ≈ W (n × k) @ H (k × m), by Lee-Seung multiplicative updates.

    Deterministic: the same V always gives the same factors. Components NNDSVD leaves at zero are
    nudged to a small positive value so the updates can use them.
    """
    v = np.asarray(v, dtype=np.float64)
    w, h = nndsvd(v, k)
    floor = max(v.mean() * 0.01, _EPS)
    w = np.maximum(w, floor)
    h = np.maximum(h, floor)
    for _ in range(iters):
        h *= (w.T @ v) / (w.T @ w @ h + _EPS)
        w *= (v @ h.T) / (w @ (h @ h.T) + _EPS)
    return w, h


def fit_weights(v: np.ndarray, h: np.ndarray, iters: int = 60) -> np.ndarray:
    """Weights W for fixed H (non-negative least squares by multiplicative updates)."""
    w = np.full((v.shape[0], h.shape[0]), 1.0 / h.shape[0])
    hht = h @ h.T
    vht = v @ h.T
    for _ in range(iters):
        w *= vht / (w @ hht + _EPS)
    return w


def _merge_alike(h: np.ndarray, threshold: float = MERGE_COSINE) -> np.ndarray:
    """Drop empty rows and fold each row into an earlier, near-identical one (heavier rows first)."""
    mass = h.sum(axis=1)
    order = [int(i) for i in np.argsort(-mass) if mass[i] > _EPS]
    kept: list[list] = []  # [distribution, mass]
    for i in order:
        row = h[i] / mass[i]
        for item in kept:
            cos = float(row @ item[0] / (np.linalg.norm(row) * np.linalg.norm(item[0]) + _EPS))
            if cos >= threshold:
                item[0] = (item[0] * item[1] + row * mass[i]) / (item[1] + mass[i])
                item[1] += mass[i]
                break
        else:
            kept.append([row, mass[i]])
    return np.array([k[0] for k in kept])


def _dominant(w: np.ndarray, weight: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Mood weights normalised to 1 per bin (0 for empty bins) and each mood's share (percent)."""
    tot = w.sum(axis=1, keepdims=True)
    norm = np.where(tot > _EPS, w / np.maximum(tot, _EPS), 0.0)
    live = weight > _EPS
    top = norm.argmax(axis=1)
    share = np.array([weight[live & (top == k)].sum() for k in range(w.shape[1])])
    return norm, share / max(weight[live].sum(), _EPS) * 100.0


def _mood_name(dist: np.ndarray) -> str:
    """ "teal & charcoal": the leading hue (if the mood has one) plus the next distinct color name."""
    cells = vocabulary.cells()
    by_name: dict[str, float] = {}
    chromatic: set[str] = set()
    for i in np.flatnonzero(dist > 0):
        c = cells[int(i)]
        base = vocabulary.NEUTRAL_NAMES[c.band] if c.sector < 0 else vocabulary.HUE_NAMES[c.sector]
        by_name[base] = by_name.get(base, 0.0) + float(dist[i])
        if c.sector >= 0:
            chromatic.add(base)
    total = sum(by_name.values()) or 1.0
    ranked = sorted(by_name, key=lambda n: -by_name[n])
    hues = [n for n in ranked if n in chromatic and by_name[n] / total >= MIN_CHROMATIC_SHARE]
    first = hues[0] if hues else ranked[0]
    rest = [n for n in ranked if n != first]
    return f"{first} & {rest[0]}" if rest else first


def _peak(norm: np.ndarray, live: np.ndarray, duration: float) -> float:
    """Time (s) where the mood dominates most: a 5-bin average, the middle of a plateau on ties."""
    kernel = np.ones(5) / 5
    score = np.convolve(np.where(live, norm, 0.0), kernel, mode="same")
    score = np.where(live, score, -1.0)
    best = np.flatnonzero(score >= score.max() - 1e-3)
    i = int(best[len(best) // 2])
    return round((i + 0.5) / len(norm) * duration, 2)


def build(
    series_sums: dict[str, np.ndarray], cell_lab: np.ndarray, duration: float, bins: int = MOOD_BINS
) -> dict | None:
    """The film's moods, sorted by share; None when the film has too little picture to factor.

    Shape: {bins, duration, moods: [{name, palette, share, series, peak}]}. `series` holds
    `bins` weights (0..1, summing to 1 over moods in each bin; all 0 where the whole bin was
    excluded). `share` is the percent of picture time where the mood is the strongest.
    """
    r = series.resample(series_sums, bins)
    hist = r["hist_sum"].astype(np.float64)
    mass = hist.sum(axis=1)
    live = mass > 1e-6
    if live.sum() < 3:
        return None
    v = np.zeros_like(hist)
    v[live] = hist[live] / mass[live, None]  # each bin is a distribution over the vocabulary
    sw = np.sqrt(mass / mass.max())  # a sparsely filled bin counts for less
    cw = chroma_weights()
    vw = v * cw  # the factorization sees chroma-weighted shares; palettes and shares use the real ones
    _, h = nmf(vw * sw[:, None], min(MOOD_K, int(live.sum())))
    h = _merge_alike(h)
    if len(h) == 0:
        return None
    weight = np.where(live, r["count"], 0.0)
    while True:
        norm_h = h / h.sum(axis=1, keepdims=True)
        norm, share = _dominant(fit_weights(vw, norm_h), weight)
        if len(h) == 1 or share.min() >= MIN_SHARE:
            break
        h = h[np.arange(len(h)) != int(share.argmin())]
    # Back to real picture shares for the palette: undo the weighting in each mood's distribution.
    real_h = norm_h / cw
    real_h /= real_h.sum(axis=1, keepdims=True)
    order = np.argsort(-share)
    moods = []
    for k in order:
        palette = profile.build_palette(cell_lab, real_h[k], MOOD_PALETTE)
        moods.append(
            {
                "name": _mood_name(norm_h[k]),
                "palette": [{kk: s[kk] for kk in ("hex", "name", "share")} for s in palette],
                "share": round(float(share[k]), 1),
                "series": [round(float(x), 3) for x in norm[:, k]],
                "peak": _peak(norm[:, k], live, duration),
            }
        )
    lightness = [float(np.nansum(real_h[k] * np.nan_to_num(cell_lab[:, 0]))) for k in order]
    _tell_apart(moods, lightness)
    return {"bins": bins, "duration": round(duration, 2), "moods": moods}


def _tell_apart(moods: list[dict], lightness: list[float]) -> None:
    """Moods that share a name differ in lightness: call them "dark …" and "light …"."""
    groups: dict[str, list[int]] = {}
    for i, m in enumerate(moods):
        groups.setdefault(m["name"], []).append(i)
    for name, idx in groups.items():
        if len(idx) < 2:
            continue
        ranked = sorted(idx, key=lambda i: lightness[i])
        words = ["dark", "light"] if len(ranked) == 2 else ["dark"] + ["mid"] * (len(ranked) - 2) + ["light"]
        for word, i in zip(words, ranked, strict=True):
            moods[i]["name"] = f"{word} {name}"

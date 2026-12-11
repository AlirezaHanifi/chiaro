"""Style map, trends and distinctiveness across the collection (US9)."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from chiaro.analysis.metrics import DESCRIPTOR_METRICS

from . import similarity
from .collection import Collection


def _mds_fit(dist: np.ndarray, dims: int = 2) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Classical (Torgerson) MDS: (coords (n, dims), W (dims, n), mu (n,)).

    W and mu project a new point from its squared distances d2 to the n fitted points:
    coords_new = W @ (mu - d2) (Gower's out-of-sample formula), so the new point lands where it
    would have if it had been part of the fit.
    """
    n = len(dist)
    if n < 2:
        return np.zeros((n, dims)), np.zeros((dims, n)), np.zeros(n)
    d2 = dist**2
    j = np.eye(n) - np.ones((n, n)) / n
    b = -0.5 * j @ d2 @ j
    vals, vecs = np.linalg.eigh(b)
    order = np.argsort(vals)[::-1][:dims]
    vals, vecs = np.maximum(vals[order], 0), vecs[:, order]
    coords = vecs * np.sqrt(vals)
    for k in range(coords.shape[1]):
        # Fix the sign so the film with the largest |coordinate| is positive: layouts don't flip.
        if coords[np.argmax(np.abs(coords[:, k])), k] < 0:
            coords[:, k] *= -1
            vecs[:, k] *= -1
    inv = np.where(vals > 1e-12, 1.0 / np.sqrt(np.where(vals > 1e-12, vals, 1.0)), 0.0)
    w = 0.5 * (vecs * inv).T
    if coords.shape[1] < dims:
        pad = dims - coords.shape[1]
        coords = np.pad(coords, ((0, 0), (0, pad)))
        w = np.pad(w, ((0, pad), (0, 0)))
    return coords, w, d2.mean(axis=0)


def mds(dist: np.ndarray, dims: int = 2) -> np.ndarray:
    """Classical (Torgerson) MDS. Deterministic up to sign; signs are fixed for stable layouts."""
    return _mds_fit(dist, dims)[0]


def layout(c: Collection) -> np.ndarray:
    """2-D coordinates scaled to [-1, 1] on the larger axis."""
    if "mds" not in c.cache:
        xy = mds(similarity.distance_matrix(c))
        span = np.abs(xy).max() if len(xy) else 0
        c.cache["mds"] = xy / span if span > 0 else xy
    return c.cache["mds"]


# Fewer titles than this is no map: three points always make a triangle, and the axis hints need
# at least this many points to say anything. Below it the map lays out every item instead.
MIN_TITLES = 4


def _hints(xy: np.ndarray, values: np.ndarray) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = {"x": [], "y": []}
    if len(xy) < MIN_TITLES:
        return out
    for k, name in enumerate(("x", "y")):
        corr = []
        for j, metric in enumerate(DESCRIPTOR_METRICS):
            v = values[:, j]
            if v.std() < 1e-9 or xy[:, k].std() < 1e-9:
                continue
            corr.append((metric, float(np.corrcoef(xy[:, k], v)[0, 1])))
        corr.sort(key=lambda mc: -abs(mc[1]))
        out[name] = [{"metric": m, "r": round(r, 2)} for m, r in corr[:2]]
    return out


def axis_hints(c: Collection) -> dict[str, list[dict]]:
    """Which metrics correlate most with each map axis, so the map can be read."""
    return _hints(layout(c), c.values)


@dataclass
class TitleMap:
    """The style map's units: one entry per film, and one per TV show (its episodes averaged).

    A show's descriptor is built from the mean of its episodes' palette histograms, metric values
    and brightness arcs, so it sits among the films by the same rules. Everything here is computed
    from the collection at query time; nothing is stored on a film.
    """

    keys: list[str]
    kinds: list[str]  # "film" | "series"
    labels: list[str]
    members: list[list[int]]  # collection row indices of the title's films / episodes
    desc: np.ndarray
    values: np.ndarray
    dist: np.ndarray
    xy: np.ndarray  # scaled to [-1, 1]
    distinct: np.ndarray
    _w: np.ndarray
    _mu: np.ndarray
    _span: float
    # "titles": MDS over titles, episodes projected in. "episodes": too few titles for a map, so the
    # MDS runs over every item and each title sits at the centroid of its items.
    layout: str = "titles"
    item_xy: np.ndarray | None = None  # per collection row, normalized; only in the episodes layout
    _hint_xy: np.ndarray | None = None
    _hint_values: np.ndarray | None = None

    def __len__(self) -> int:
        return len(self.keys)

    def nearest(self, i: int, k: int = 3) -> list[tuple[int, float]]:
        """[(title index, similarity 0-100)] of the k closest other titles."""
        d = self.dist[i]
        order = [j for j in np.argsort(d, kind="stable") if j != i][:k]
        return [(int(j), round(float(similarity.to_similarity(d[j])), 1)) for j in order]

    def project(self, desc: np.ndarray) -> np.ndarray:
        """Where single films (descriptor rows) would sit on this map, e.g. a show's episodes."""
        if not len(self) or not len(desc):
            return np.zeros((len(desc), 2))
        d2 = similarity.pairwise_distances(desc, self.desc) ** 2
        xy = (self._mu[None, :] - d2) @ self._w.T
        return xy / self._span if self._span > 0 else xy

    def axis_hints(self) -> dict[str, list[dict]]:
        if self._hint_xy is not None and self._hint_values is not None:
            return _hints(self._hint_xy, self._hint_values)
        return _hints(self.xy, self.values)


def build_titles(c: Collection, series_of: dict[int, str]) -> TitleMap:
    """Group the collection's films into titles. `series_of` maps an episode's film id to its show."""
    key = ("titles", tuple(sorted(series_of.items())))
    if key in c.cache:
        return c.cache[key]
    keys: list[str] = []
    kinds: list[str] = []
    labels: list[str] = []
    members: list[list[int]] = []
    by_show: dict[str, int] = {}
    for i, fid in enumerate(c.film_ids):
        show = series_of.get(int(fid))
        if show is None:
            keys.append(f"f{int(fid)}")
            kinds.append("film")
            labels.append("")
            members.append([i])
        elif show.casefold() in by_show:
            members[by_show[show.casefold()]].append(i)
        else:
            by_show[show.casefold()] = len(keys)
            keys.append(f"s:{show.casefold()}")
            kinds.append("series")
            labels.append(show)
            members.append([i])
    n = len(keys)
    hist = np.stack([c.hist[m].mean(axis=0) for m in members]) if n else np.zeros((0, c.hist.shape[1]))
    values = np.stack([c.values[m].mean(axis=0) for m in members]) if n else np.zeros((0, c.values.shape[1]))
    arc = np.stack([c.arc[m].mean(axis=0) for m in members]) if n else np.zeros((0, c.arc.shape[1]))
    desc = similarity.descriptors(hist, values, arc)
    dist = similarity.pairwise_distances(desc)
    coords, w, mu = _mds_fit(dist)
    span = float(np.abs(coords).max()) if n else 0.0
    tm = TitleMap(
        keys=keys,
        kinds=kinds,
        labels=labels,
        members=members,
        desc=desc,
        values=values,
        dist=dist,
        xy=coords / span if span > 0 else coords,
        distinct=similarity.distinctiveness_of(dist),
        _w=w,
        _mu=mu,
        _span=span,
    )
    if n < MIN_TITLES and len(c) >= MIN_TITLES:
        # Too few titles to lay out: place every item, and put each title at the mean of its items.
        item_xy = layout(c)
        tm.layout = "episodes"
        tm.item_xy = item_xy
        tm.xy = np.stack([item_xy[m].mean(axis=0) for m in members])
        tm._hint_xy = item_xy
        tm._hint_values = c.values
    c.cache[key] = tm
    return tm


def decade_summary(years: list[int | None], values: list[float | None]) -> list[dict]:
    buckets: dict[int, list[float]] = {}
    for y, v in zip(years, values, strict=True):
        if y is None or v is None:
            continue
        buckets.setdefault(y // 10 * 10, []).append(v)
    return [
        {
            "decade": d,
            "n": len(vs),
            "median": round(float(np.median(vs)), 3),
            "p25": round(float(np.percentile(vs, 25)), 3),
            "p75": round(float(np.percentile(vs, 75)), 3),
        }
        for d, vs in sorted(buckets.items())
    ]

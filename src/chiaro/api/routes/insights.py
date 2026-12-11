"""Collection-level patterns: style map, trends over release years, distinctiveness (US9)."""

from __future__ import annotations

import re
import sqlite3
from collections import Counter

import numpy as np
from fastapi import APIRouter, Depends, HTTPException, Query

from chiaro.analysis import profile
from chiaro.analysis.metrics import REGISTRY
from chiaro.catalog import queries
from chiaro.insights import atlas, collection, similarity

from ..deps import get_conn

router = APIRouter(tags=["insights"])


_EPISODE_CODE = re.compile(r"^(.*\S)\s+S\d+E\d+$")
_MAP_PALETTE = 5


def _show_of(title: str) -> str:
    m = _EPISODE_CODE.match(title)
    return m.group(1) if m else title


def _series_palette(c: collection.Collection, members: list[int]) -> list[dict]:
    """A show's palette, built like a film's: from its episodes' averaged vocabulary histogram
    (each cell's color is the share-weighted mean of the episodes' colors for that cell)."""
    hist = c.hist[members].astype(np.float64)
    weights = hist.sum(axis=0)
    lab = (c.cell_lab[members] * hist[:, :, None]).sum(axis=0) / np.maximum(weights, 1e-12)[:, None]
    palette = profile.build_palette(lab, weights / max(len(members), 1), _MAP_PALETTE)
    return [{"hex": sw["hex"], "name": sw["name"], "share": round(float(sw["share"]), 4)} for sw in palette]


@router.get("/atlas")
def get_atlas(conn: sqlite3.Connection = Depends(get_conn)):
    """The style map: one point per film and one per TV show (episodes averaged, see atlas.TitleMap)."""
    c = collection.load(conn)
    cards = {card["id"]: card for card in queries.film_cards(conn)}
    mask = np.array([int(f) in cards for f in c.film_ids], dtype=bool)
    if not mask.all():  # analyzed films whose file is ignored have no card: leave them off the map
        c = collection.Collection(
            key=(*c.key, "cards"),
            film_ids=c.film_ids[mask],
            hist=c.hist[mask],
            cell_lab=c.cell_lab[mask],
            arc=c.arc[mask],
            values=c.values[mask],
        )
    present = {int(f) for f in c.film_ids}
    series_of = {
        r["id"]: _show_of(r["title"])
        for r in conn.execute("SELECT id, title FROM films WHERE episode IS NOT NULL")
        if r["id"] in present
    }
    show_group = {
        r["name"].casefold(): r["id"]
        for r in conn.execute("SELECT id, name FROM groups WHERE kind = 'franchise' ORDER BY id DESC")
    }
    tm = atlas.build_titles(c, series_of)
    points = []
    for i, key in enumerate(tm.keys):
        rows = [int(c.film_ids[j]) for j in tm.members[i]]
        member_cards = [cards[f] for f in rows]
        first = member_cards[0]
        series = tm.kinds[i] == "series"
        if series:
            years = [m["year"] for m in member_cards if m["year"]]
            directors = [
                d for d, _ in Counter(d for m in member_cards for d in m["directors"]).most_common(1)
            ]
            franchise = tm.labels[i]
        else:
            years = [first["year"]] if first["year"] else []
            directors = first["directors"]
            franchise = first["franchises"][0]["name"] if first["franchises"] else None
        points.append(
            {
                "key": key,
                "kind": tm.kinds[i],
                "id": rows[0],
                "label": tm.labels[i] if series else first["title"],
                "year": min(years) if years else None,
                "x": round(float(tm.xy[i, 0]), 4),
                "y": round(float(tm.xy[i, 1]), 4),
                "distinctiveness": round(float(tm.distinct[i]), 1),
                "episodes": len(rows) if series else None,
                "group_id": show_group.get(tm.labels[i].casefold()) if series else None,
                "directors": directors,
                "franchise": franchise,
                "palette": _series_palette(c, list(tm.members[i]))
                if series
                else first["palette"][:_MAP_PALETTE],
                "nearest": [{"key": tm.keys[j], "similarity": sim} for j, sim in tm.nearest(i)],
            }
        )
    # Episodes of each show, placed on the same map (for expanding a show into its episodes).
    episodes = []
    for i, members in enumerate(tm.members):
        if tm.kinds[i] != "series":
            continue
        pos = (
            tm.item_xy[members]
            if tm.item_xy is not None
            else tm.project(similarity.collection_descriptors(c)[members])
        )
        for row, (ex, ey) in zip(members, pos, strict=True):
            fid = int(c.film_ids[row])
            episodes.append(
                {
                    "id": fid,
                    "series": tm.keys[i],
                    "title": cards[fid]["title"],
                    "x": round(float(ex), 4),
                    "y": round(float(ey), 4),
                }
            )
    return {
        "points": points,
        "films": [cards[p["id"]] for p in points if p["kind"] == "film"],
        "episodes": episodes,
        "axes": tm.axis_hints(),
        "count": len(points),
        "items": len(c),
        "layout": tm.layout,
    }


def _fit(xs: list[float], ys: list[float]) -> dict | None:
    """Pearson r and the least-squares line of y on x; None under 3 points or with no spread."""
    if len(xs) < 3:
        return None
    x, y = np.asarray(xs, dtype=np.float64), np.asarray(ys, dtype=np.float64)
    dx, dy = x - x.mean(), y - y.mean()
    sxx, syy, sxy = float((dx * dx).sum()), float((dy * dy).sum()), float((dx * dy).sum())
    if sxx <= 1e-12 or syy <= 1e-12:
        return None
    slope = sxy / sxx
    return {
        "n": len(xs),
        "r": round(sxy / (sxx * syy) ** 0.5, 4),
        "slope": slope,
        "intercept": float(y.mean() - slope * x.mean()),
    }


@router.get("/trends")
def trends(
    metric: str = Query("brightness"),
    x: str = Query("year"),
    conn: sqlite3.Connection = Depends(get_conn),
):
    """One measure against release year or against another measure, with a least-squares fit."""
    if metric not in REGISTRY:
        raise HTTPException(400, f"unknown metric: {metric}")
    if x != "year" and x not in REGISTRY:
        raise HTTPException(400, f"unknown x axis: {x}")
    cards = {card["id"]: card for card in queries.film_cards(conn)}
    rows = queries.film_rows(conn)
    full = queries.measurements(conn, [r["analysis_id"] for r in rows if r["analysis_id"]], full=True)
    show_group = {
        r["name"].casefold(): r["id"]
        for r in conn.execute("SELECT id, name FROM groups WHERE kind = 'franchise' ORDER BY id DESC")
    }
    points = []
    for r in rows:
        measured = full.get(r["analysis_id"], {}) if r["analysis_id"] else {}
        v = measured.get(metric)
        if v is None or v.get("value") is None:
            continue
        if x == "year":
            if r["year"] is None:
                continue
            xv = float(r["year"])
        else:
            xm = measured.get(x)
            if xm is None or xm.get("value") is None:
                continue
            xv = xm["value"]
        card = cards.get(r["id"], {})
        episode = r["episode"] is not None
        show = _show_of(r["title"]) if episode else None
        points.append(
            {
                "id": r["id"],
                "title": r["title"],
                "year": r["year"],
                "value": v["value"],
                "p10": v.get("p10"),
                "p90": v.get("p90"),
                "x": xv,
                "show": show,
                "season": r["season"],
                "episode": r["episode"],
                "episode_title": r["episode_title"],
                "group_id": show_group.get(show.casefold()) if show else None,
                "directors": card.get("directors", []),
            }
        )
    points.sort(key=lambda p: p["x"])
    decades = (
        atlas.decade_summary([p["year"] for p in points], [p["value"] for p in points]) if x == "year" else []
    )
    return {
        "metric": metric,
        "x": x,
        "points": points,
        "decades": decades,
        "fit": _fit([p["x"] for p in points], [p["value"] for p in points]),
    }


@router.get("/distinctive")
def distinctive(limit: int = Query(12, ge=1, le=200), conn: sqlite3.Connection = Depends(get_conn)):
    c = collection.load(conn)
    if len(c) < 3:
        return {"most": [], "least": [], "count": len(c)}
    cards = {card["id"]: card for card in queries.film_cards(conn)}
    dist = similarity.distinctiveness(c)
    d = similarity.distance_matrix(c).copy()
    np.fill_diagonal(d, np.inf)
    nearest = np.argmin(d, axis=1)

    def item(i: int) -> dict | None:
        fid = int(c.film_ids[i])
        if fid not in cards:
            return None
        n = int(nearest[i])
        return {
            "film": cards[fid],
            "distinctiveness": round(float(dist[i]), 1),
            "nearest": {
                "id": int(c.film_ids[n]),
                "title": cards.get(int(c.film_ids[n]), {}).get("title"),
                "similarity": round(float(similarity.to_similarity(d[i, n])), 1),
            },
        }

    order = np.argsort(-dist)
    most = [x for x in (item(int(i)) for i in order[:limit]) if x]
    least = [x for x in (item(int(i)) for i in order[::-1][:limit]) if x]
    return {"most": most, "least": least, "count": len(c)}

"""Side-by-side comparison of 2–40 films on normalized runtime (US4)."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query

from chiaro.analysis import series
from chiaro.catalog import queries
from chiaro.insights import collection, similarity

from ..deps import data_dir, get_conn
from .films import film_series

router = APIRouter(tags=["compare"])

MIN_FILMS, MAX_FILMS = 2, 40


def parse_ids(ids: str) -> list[int]:
    try:
        out = [int(x) for x in ids.split(",") if x.strip()]
    except ValueError as exc:
        raise HTTPException(400, "ids must be comma-separated integers") from exc
    out = list(dict.fromkeys(out))
    if not MIN_FILMS <= len(out) <= MAX_FILMS:
        raise HTTPException(400, f"compare needs {MIN_FILMS}–{MAX_FILMS} distinct films")
    return out


@router.get("/compare")
def compare(
    ids: str,
    bins: int = Query(120, ge=series.MIN_BINS, le=series.MAX_BINS),
    conn: sqlite3.Connection = Depends(get_conn),
    d: Path = Depends(data_dir),
):
    film_ids = parse_ids(ids)
    films = []
    for fid in film_ids:
        detail = queries.film_detail(conn, d, fid)
        if detail is None:
            raise HTTPException(404, f"film {fid} not found")
        films.append(
            {
                **{
                    k: detail[k]
                    for k in (
                        "id",
                        "title",
                        "year",
                        "directors",
                        "franchises",
                        "status",
                        "tier",
                        "flags",
                        "palette",
                        "metrics",
                        "metrics_full",
                        "strip",
                        "still",
                        "stills",
                        "sprite",
                        "hue",
                        "duration",
                        "exclusions",
                    )
                },
                "series": film_series(conn, d, fid, bins),
            }
        )
    c = collection.load(conn)
    sim = similarity.pairwise(c, film_ids)
    pairs = []
    for i, a in enumerate(film_ids):
        for j in range(i + 1, len(film_ids)):
            b = film_ids[j]
            pairs.append(
                {"a": a, "b": b, "similarity": sim[i][j], "differences": similarity.explain(c, a, b)}
            )
    return {"films": films, "similarity": sim, "pairs": pairs, "bins": bins}

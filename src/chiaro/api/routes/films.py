"""Films: collection listing with filters, one film in depth, edits, and analysis actions."""

from __future__ import annotations

import csv
import io
import json
import sqlite3
from datetime import date
from pathlib import Path

import numpy as np
from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request, Response

from chiaro.analysis import pipeline, series
from chiaro.analysis.metrics import REGISTRY
from chiaro.catalog import metadata, queries
from chiaro.color.vocabulary import N_CELLS
from chiaro.db import Tx
from chiaro.insights import collection, similarity
from chiaro.jobs import planner

from ..deps import data_dir, get_conn, runner

router = APIRouter(tags=["films"])

STATUS_GROUPS = {
    "analyzed": lambda c: c["tier"] is not None,
    "deep": lambda c: c["tier"] == "deep",
    "survey": lambda c: c["tier"] == "survey",
    "pending": lambda c: c["tier"] is None and c["status"] in ("pending", "queued", "analyzing"),
    "failed": lambda c: c["status"] == "failed",
    "offline": lambda c: c["status"] == "offline",
}


def _sort_key(sort: str):
    if sort == "title":
        return lambda c: (c["title"] or "").casefold().removeprefix("the ")
    if sort == "year":
        return lambda c: (c["year"] is None, c["year"] or 0, c["title"].casefold())
    if sort == "added":
        return lambda c: c["added_at"] or ""
    if sort in REGISTRY:
        return lambda c: (c["metrics"].get(sort) is None, c["metrics"].get(sort) or 0)
    raise HTTPException(400, f"unknown sort: {sort}")


@router.get("/films")
def list_films(
    request: Request,
    q: str | None = None,
    status: str | None = None,
    group: int | None = None,
    sort: str = "title",
    order: str = "asc",
    flag: str | None = None,
    conn: sqlite3.Connection = Depends(get_conn),
):
    cards = queries.film_cards(conn)
    if q:
        needle = q.casefold()
        cards = [
            c
            for c in cards
            if needle in (c["title"] or "").casefold()
            or needle in (c["original_title"] or "").casefold()
            or any(needle in d.casefold() for d in c["directors"])
            or any(needle in f["name"].casefold() for f in c["franchises"])
            or (c["year"] is not None and needle == str(c["year"]))
        ]
    if status:
        if status not in STATUS_GROUPS:
            raise HTTPException(400, f"unknown status: {status}")
        cards = [c for c in cards if STATUS_GROUPS[status](c)]
    if group is not None:
        members = {
            r[0] for r in conn.execute("SELECT film_id FROM group_members WHERE group_id = ?", (group,))
        }
        cards = [c for c in cards if c["id"] in members]
    if flag:
        cards = [c for c in cards if flag in c["flags"]]
    for key, raw in request.query_params.items():
        for prefix, keep in (("min_", lambda v, x: v >= x), ("max_", lambda v, x: v <= x)):
            if key.startswith(prefix):
                metric = key[len(prefix) :]
                if metric not in REGISTRY:
                    raise HTTPException(400, f"unknown metric: {metric}")
                try:
                    bound = float(raw)
                except ValueError as exc:
                    raise HTTPException(400, f"{key} must be a number") from exc
                cards = [
                    c
                    for c in cards
                    if c["metrics"].get(metric) is not None and keep(c["metrics"][metric], bound)
                ]
    if order not in ("asc", "desc"):
        raise HTTPException(400, "order must be asc or desc")
    cards.sort(key=_sort_key(sort), reverse=order == "desc")
    if sort in REGISTRY:  # films without the metric always last
        cards.sort(key=lambda c: c["metrics"].get(sort) is None)
    return {"films": cards, "total": len(cards)}


def _detail_or_404(conn: sqlite3.Connection, d: Path, film_id: int) -> dict:
    detail = queries.film_detail(conn, d, film_id)
    if detail is None:
        raise HTTPException(404, "film not found")
    return detail


@router.get("/films/{film_id}")
def get_film(film_id: int, conn: sqlite3.Connection = Depends(get_conn), d: Path = Depends(data_dir)):
    return _detail_or_404(conn, d, film_id)


def _current_artifact(conn: sqlite3.Connection, film_id: int) -> sqlite3.Row | None:
    rows = queries.film_rows(conn, film_id)
    if not rows:
        raise HTTPException(404, "film not found")
    r = rows[0]
    if not r["analysis_id"]:
        return None
    return conn.execute("SELECT * FROM analyses WHERE id = ?", (r["analysis_id"],)).fetchone()


def film_series(conn: sqlite3.Connection, d: Path, film_id: int, bins: int) -> dict | None:
    a = _current_artifact(conn, film_id)
    if a is None or not a["artifact_dir"]:
        return None
    try:
        s = pipeline.load_series(d, a["artifact_dir"])
    except FileNotFoundError:
        return None
    cell_lab = np.frombuffer(a["cell_lab"], np.float32).reshape(N_CELLS, 3) if a["cell_lab"] else None
    out = series.to_json(s, bins, cell_lab)
    summary = json.loads(a["summary_json"] or "{}")
    duration = summary.get("duration")
    out["duration"] = duration
    credits = (summary.get("exclusions") or {}).get("credits_start")
    out["credits"] = {"start": round(credits / duration, 4), "end": 1.0} if credits and duration else None
    out["tier"] = a["tier"]
    return out


@router.get("/films/{film_id}/series")
def get_series(
    film_id: int,
    bins: int = Query(360, ge=series.MIN_BINS, le=series.MAX_BINS),
    conn: sqlite3.Connection = Depends(get_conn),
    d: Path = Depends(data_dir),
):
    out = film_series(conn, d, film_id, bins)
    if out is None:
        raise HTTPException(404, "film has no analysis yet")
    return out


@router.patch("/films/{film_id}")
def edit_film(
    film_id: int,
    body: dict = Body(...),
    conn: sqlite3.Connection = Depends(get_conn),
    d: Path = Depends(data_dir),
):
    if conn.execute("SELECT 1 FROM films WHERE id = ?", (film_id,)).fetchone() is None:
        raise HTTPException(404, "film not found")
    allowed = {"title", "original_title", "year", "directors", "franchises"}
    unknown = set(body) - allowed
    if unknown:
        raise HTTPException(400, f"unknown fields: {', '.join(sorted(unknown))}")
    fields: dict = {}
    if "title" in body:
        title = str(body["title"] or "").strip()
        if not title:
            raise HTTPException(400, "title cannot be empty")
        fields["title"] = title
    if "original_title" in body:
        fields["original_title"] = (
            (str(body["original_title"]).strip() or None) if body["original_title"] else None
        )
    if "year" in body and body["year"] is not None:
        try:
            year = int(body["year"])
        except (TypeError, ValueError) as exc:
            raise HTTPException(400, "year must be an integer") from exc
        if not 1878 <= year <= date.today().year + 2:
            raise HTTPException(400, f"year must be between 1878 and {date.today().year + 2}")
        fields["year"] = year
    for key in ("directors", "franchises"):
        if key in body and not (isinstance(body[key], list) and all(isinstance(x, str) for x in body[key])):
            raise HTTPException(400, f"{key} must be a list of names")
    with Tx(conn):
        if fields:
            # User edits always win; clearing original_title is allowed explicitly.
            if "original_title" in fields and fields["original_title"] is None:
                prov = json.loads(
                    conn.execute("SELECT provenance FROM films WHERE id = ?", (film_id,)).fetchone()[0]
                )
                prov["original_title"] = "user"
                conn.execute(
                    "UPDATE films SET original_title = NULL, provenance = ? WHERE id = ?",
                    (json.dumps(prov), film_id),
                )
                fields.pop("original_title")
            metadata.apply(conn, film_id, fields, "user")
        if "directors" in body:
            metadata.set_memberships(conn, film_id, "director", body["directors"], "user")
        if "franchises" in body:
            metadata.set_memberships(conn, film_id, "franchise", body["franchises"], "user")
        metadata.cleanup(conn)
    return _detail_or_404(conn, d, film_id)


@router.get("/films/{film_id}/similar")
def similar_films(
    film_id: int, limit: int = Query(8, ge=1, le=50), conn: sqlite3.Connection = Depends(get_conn)
):
    if conn.execute("SELECT 1 FROM films WHERE id = ?", (film_id,)).fetchone() is None:
        raise HTTPException(404, "film not found")
    c = collection.load(conn)
    hits = similarity.similar(c, film_id, limit)
    cards = {card["id"]: card for card in queries.film_cards(conn)}
    return [
        {"film": cards[fid], "similarity": sim, "differences": similarity.explain(c, film_id, fid)}
        for fid, sim, _ in hits
        if fid in cards
    ]


def _primary_media(conn: sqlite3.Connection, film_id: int) -> int:
    rows = queries.film_rows(conn, film_id)
    if not rows:
        raise HTTPException(404, "film not found")
    return int(rows[0]["media_id"])


@router.post("/films/{film_id}/prioritize", status_code=202)
def prioritize(film_id: int, conn: sqlite3.Connection = Depends(get_conn), r=Depends(runner)):
    planner.prioritize(conn, _primary_media(conn, film_id))
    if r:
        r.wake()
    return {"queued": True}


@router.post("/films/{film_id}/reanalyze", status_code=202)
def reanalyze(
    film_id: int, tier: str | None = None, conn: sqlite3.Connection = Depends(get_conn), r=Depends(runner)
):
    if tier not in (None, "survey", "deep"):
        raise HTTPException(400, "tier must be survey or deep")
    planner.reanalyze(conn, _primary_media(conn, film_id), tier)
    if r:
        r.wake()
    return {"queued": True}


@router.get("/films/{film_id}/export")
def export(
    film_id: int,
    format: str = Query("json", pattern="^(json|csv)$"),
    conn: sqlite3.Connection = Depends(get_conn),
    d: Path = Depends(data_dir),
):
    detail = _detail_or_404(conn, d, film_id)
    slug = (
        "".join(ch if ch.isalnum() else "-" for ch in detail["title"]).strip("-").lower() or f"film-{film_id}"
    )
    if format == "json":
        payload = {
            k: detail[k]
            for k in (
                "id",
                "title",
                "original_title",
                "year",
                "directors",
                "genres",
                "tier",
                "flags",
                "palette",
                "metrics_full",
                "exclusions",
                "cuts",
            )
        }
        payload["series"] = film_series(conn, d, film_id, 360)
        payload["metric_definitions"] = {
            k: REGISTRY[k].to_dict() for k in detail["metrics_full"] if k in REGISTRY
        }
        return Response(
            json.dumps(payload, indent=2),
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="{slug}.chiaro.json"'},
        )
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["metric", "name", "unit", "value", "p10", "p50", "p90", "definition"])
    for key, v in detail["metrics_full"].items():
        m = REGISTRY.get(key)
        w.writerow(
            [
                key,
                m.name if m else key,
                m.unit if m else "",
                v.get("value"),
                v.get("p10"),
                v.get("p50"),
                v.get("p90"),
                m.definition if m else "",
            ]
        )
    return Response(
        buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{slug}.chiaro.csv"'},
    )

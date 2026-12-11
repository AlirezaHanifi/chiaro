"""Match films to Wikidata for standard titles, years and directors (catalog/online.py).

Every call here is an explicit request from the owner, so it may reach the network even when the
automatic "Match titles online" setting is off.
"""

from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Body, Depends, HTTPException, Request

from chiaro import db
from chiaro.catalog import online
from chiaro.insights import collection

from ..deps import get_conn

router = APIRouter(tags=["matching"])


def _film(conn: sqlite3.Connection, film_id: int) -> sqlite3.Row:
    row = conn.execute("SELECT id, title, year, episode FROM films WHERE id = ?", (film_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "film not found")
    return row


@router.get("/films/{film_id}/matches")
def matches(film_id: int, q: str | None = None, year: int | None = None, conn=Depends(get_conn)):
    """Wikidata candidates for a film, best first (`q` and `year` override the current title/year)."""
    film = _film(conn, film_id)
    title = (q or film["title"]).strip()
    try:
        cands = online.search(title, year if q else (year or film["year"]))
    except online.OnlineError as exc:
        raise HTTPException(502, str(exc)) from exc
    return {"query": title, "candidates": [c.to_dict() for c in cands]}


@router.put("/films/{film_id}/match")
def set_match(film_id: int, body: dict = Body(...), conn=Depends(get_conn)):
    """Apply a candidate returned by /matches (`{candidate: {...}}`)."""
    _film(conn, film_id)
    c = body.get("candidate") or {}
    if not str(c.get("id", "")).startswith("wikidata:Q") or not c.get("title"):
        raise HTTPException(400, "candidate with a wikidata id and a title is required")
    year = c.get("year")
    cand = online.Candidate(
        id=c["id"], title=str(c["title"])[:300], original_title=c.get("original_title"),
        year=int(year) if year else None, directors=[str(d)[:200] for d in c.get("directors") or []][:10],
    )  # fmt: skip
    online.apply(conn, film_id, cand)
    collection.invalidate()
    return {"external_id": cand.id}


@router.delete("/films/{film_id}/match", status_code=204)
def clear_match(film_id: int, conn=Depends(get_conn)):
    _film(conn, film_id)
    online.unmatch(conn, film_id)


@router.get("/match")
def match_progress():
    return online.progress()


@router.post("/match", status_code=202)
def match_everything(request: Request, body: dict | None = Body(None)):
    """Match every film not matched yet; `{retry: true}` also retries the ones left unsure;
    `{ids: [...]}` only those films."""
    data_dir = request.app.state.data_dir
    body = body or {}
    ids = body.get("ids")
    started = online.match_all(
        lambda: db.connect(data_dir, migrate=False),
        retry=bool(body.get("retry")),
        ids=[int(i) for i in ids] if isinstance(ids, list) else None,
    )
    return {"started": started, **online.progress()}

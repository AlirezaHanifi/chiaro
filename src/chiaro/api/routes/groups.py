"""Franchises, directors and custom groups, and how a group's look evolves (US5)."""

from __future__ import annotations

import re
import sqlite3

import numpy as np
from fastapi import APIRouter, Body, Depends, HTTPException, Query, Response

from chiaro.analysis.metrics import DESCRIPTOR_METRICS
from chiaro.analysis.profile import build_palette
from chiaro.catalog import online, queries
from chiaro.db import Tx, utcnow
from chiaro.insights import collection, evolution

from ..deps import get_conn

router = APIRouter(tags=["groups"])
KINDS = ("franchise", "director", "custom")


def _ordered(group: sqlite3.Row, cards: list[dict], positions: dict[int, int]) -> list[dict]:
    if cards and all(c["episode"] is not None for c in cards):  # a show: in broadcast order
        return sorted(cards, key=lambda c: (c["season"] or 0, c["episode"], c["title"].casefold()))
    if group["kind"] == "custom":
        return sorted(cards, key=lambda c: (positions.get(c["id"], 0), c["year"] or 0, c["title"]))
    return sorted(cards, key=lambda c: (c["year"] is None, c["year"] or 0, c["title"].casefold()))


def _merged_palette(cards: list[dict]) -> list[dict]:
    swatches = [(s, 1 / len(cards)) for c in cards for s in c["palette"]] if cards else []
    if not swatches:
        return []
    # Card palettes carry hex only; rebuild Lab from hex to merge.
    from chiaro.color import oklab

    labs = np.array(
        [
            oklab.srgb8_to_oklab(
                np.array([[int(s["hex"][i : i + 2], 16) for i in (1, 3, 5)]], dtype=np.uint8)
            )[0]
            for s, _ in swatches
        ],
        dtype=np.float64,
    )
    weights = np.array([s["share"] * w for s, w in swatches])
    return [{k: p[k] for k in ("hex", "share", "name")} for p in build_palette(labs, weights, k=6)]


def _group_or_404(conn: sqlite3.Connection, group_id: int) -> sqlite3.Row:
    g = conn.execute("SELECT * FROM groups WHERE id = ?", (group_id,)).fetchone()
    if g is None:
        raise HTTPException(404, "group not found")
    return g


@router.get("/groups")
def list_groups(kind: str | None = Query(None), conn: sqlite3.Connection = Depends(get_conn)):
    if kind is not None and kind not in KINDS:
        raise HTTPException(400, f"kind must be one of {', '.join(KINDS)}")
    cards = {c["id"]: c for c in queries.film_cards(conn)}
    members: dict[int, list[int]] = {}
    for r in conn.execute("SELECT group_id, film_id FROM group_members ORDER BY position"):
        members.setdefault(r["group_id"], []).append(r["film_id"])
    episodes = {r[0] for r in conn.execute("SELECT id FROM films WHERE episode IS NOT NULL")}
    sql = "SELECT * FROM groups" + (" WHERE kind = ?" if kind else "") + " ORDER BY kind, name COLLATE NOCASE"
    out = []
    for g in conn.execute(sql, (kind,) if kind else ()):
        films = [cards[f] for f in members.get(g["id"], []) if f in cards]
        if not films and g["kind"] != "custom":
            continue
        analyzed = [c for c in films if c["tier"]]
        years = [c["year"] for c in films if c["year"]]
        all_eps = bool(films) and all(c["id"] in episodes for c in films)
        is_series = all_eps and g["kind"] == "franchise"
        out.append(
            {
                "id": g["id"],
                "kind": g["kind"],
                "name": g["name"],
                "source": g["source"],
                "external_id": g["external_id"],
                "series": is_series,
                "episodes": all_eps,
                "seasons": len({c["season"] for c in films}) if is_series else 0,
                "count": len(films),
                "analyzed": len(analyzed),
                "years": [min(years), max(years)] if years else [],
                "palette": _merged_palette(analyzed),
                "film_ids": [c["id"] for c in _ordered(g, films, {})],
                "strips": [c["strip"] for c in _ordered(g, analyzed, {})][:12],
            }
        )
    return out


def _positions(conn: sqlite3.Connection, group_id: int) -> dict[int, int]:
    return {
        r["film_id"]: r["position"]
        for r in conn.execute("SELECT film_id, position FROM group_members WHERE group_id = ?", (group_id,))
    }


@router.get("/groups/{group_id}")
def get_group(group_id: int, conn: sqlite3.Connection = Depends(get_conn)):
    g = _group_or_404(conn, group_id)
    pos = _positions(conn, group_id)
    cards = [c for c in queries.film_cards(conn) if c["id"] in pos]
    return {
        "id": g["id"],
        "kind": g["kind"],
        "name": g["name"],
        "source": g["source"],
        "external_id": g["external_id"],
        "series": g["kind"] == "franchise" and bool(cards) and all(c["episode"] is not None for c in cards),
        "episodes": bool(cards) and all(c["episode"] is not None for c in cards),
        "films": _ordered(g, cards, pos),
    }


def _validate_film_ids(conn: sqlite3.Connection, film_ids) -> list[int]:
    if not isinstance(film_ids, list) or not all(isinstance(x, int) for x in film_ids):
        raise HTTPException(400, "film_ids must be a list of integers")
    ids = list(dict.fromkeys(film_ids))
    if ids:
        found = {
            r[0] for r in conn.execute(f"SELECT id FROM films WHERE id IN ({','.join('?' * len(ids))})", ids)
        }
        missing = [i for i in ids if i not in found]
        if missing:
            raise HTTPException(404, f"films not found: {missing}")
    return ids


def _set_members(conn: sqlite3.Connection, group_id: int, ids: list[int]) -> None:
    conn.execute("DELETE FROM group_members WHERE group_id = ?", (group_id,))
    conn.executemany(
        "INSERT INTO group_members (group_id, film_id, source, position) VALUES (?, ?, 'user', ?)",
        [(group_id, fid, i) for i, fid in enumerate(ids)],
    )


@router.post("/groups", status_code=201)
def create_group(body: dict = Body(...), conn: sqlite3.Connection = Depends(get_conn)):
    name = str(body.get("name") or "").strip()
    if not name:
        raise HTTPException(400, "name is required")
    ids = _validate_film_ids(conn, body.get("film_ids", []))
    with Tx(conn):
        if conn.execute(
            "SELECT 1 FROM groups WHERE kind = 'custom' AND name = ? COLLATE NOCASE", (name,)
        ).fetchone():
            raise HTTPException(409, "a custom group with this name exists")
        gid = int(
            conn.execute(
                "INSERT INTO groups (kind, name, source, created_at) VALUES ('custom', ?, 'user', ?)",
                (name, utcnow()),
            ).lastrowid
        )
        _set_members(conn, gid, ids)
    return get_group(gid, conn)


@router.put("/groups/{group_id}/members")
def put_members(group_id: int, body: dict = Body(...), conn: sqlite3.Connection = Depends(get_conn)):
    g = _group_or_404(conn, group_id)
    if g["kind"] != "custom":
        raise HTTPException(
            409, "only custom groups can be edited here; edit a film's directors/franchises instead"
        )
    ids = _validate_film_ids(conn, body.get("film_ids"))
    with Tx(conn):
        _set_members(conn, group_id, ids)
    return get_group(group_id, conn)


@router.patch("/groups/{group_id}")
def rename_group(group_id: int, body: dict = Body(...), conn: sqlite3.Connection = Depends(get_conn)):
    g = _group_or_404(conn, group_id)
    if g["kind"] != "custom":
        raise HTTPException(409, "only custom groups can be renamed")
    name = str(body.get("name") or "").strip()
    if not name:
        raise HTTPException(400, "name is required")
    clash = conn.execute(
        "SELECT 1 FROM groups WHERE kind = 'custom' AND name = ? COLLATE NOCASE AND id != ?", (name, group_id)
    ).fetchone()
    if clash:
        raise HTTPException(409, "a custom group with this name exists")
    conn.execute("UPDATE groups SET name = ? WHERE id = ?", (name, group_id))
    return get_group(group_id, conn)


@router.delete("/groups/{group_id}", status_code=204)
def delete_group(group_id: int, conn: sqlite3.Connection = Depends(get_conn)):
    g = _group_or_404(conn, group_id)
    if g["kind"] != "custom":
        raise HTTPException(409, "only custom groups can be deleted")
    conn.execute("DELETE FROM groups WHERE id = ?", (group_id,))
    return Response(status_code=204)


def _series_cards(conn: sqlite3.Connection, g: sqlite3.Row) -> list[dict]:
    """The episodes of a show group in broadcast order; 400 if the group is not a show."""
    pos = _positions(conn, g["id"])
    cards = [c for c in queries.film_cards(conn) if c["id"] in pos]
    if g["kind"] != "franchise" or not cards or any(c["episode"] is None for c in cards):
        raise HTTPException(400, "this group is not a TV series")
    return _ordered(g, cards, pos)


def _median(values: list[float]) -> float:
    return round(float(np.median(values)), 2)


@router.get("/groups/{group_id}/seasons")
def group_seasons(group_id: int, conn: sqlite3.Connection = Depends(get_conn)):
    """One summary per season of a show, computed from the episodes' stored values at query time."""
    g = _group_or_404(conn, group_id)
    cards = _series_cards(conn, g)
    out = []
    for season in sorted({c["season"] or 0 for c in cards}):
        eps = [c for c in cards if (c["season"] or 0) == season]
        analyzed = [c for c in eps if c["tier"]]
        years = [c["year"] for c in eps if c["year"]]
        keys = sorted({k for c in analyzed for k, v in c["metrics"].items() if v is not None})
        out.append(
            {
                "season": season,
                "count": len(eps),
                "analyzed": len(analyzed),
                "film_ids": [c["id"] for c in eps],
                "palette": _merged_palette(analyzed),
                "strips": [c["strip"] for c in analyzed],
                "metrics": {
                    k: _median([c["metrics"][k] for c in analyzed if c["metrics"].get(k) is not None])
                    for k in keys
                },
                "years": [min(years), max(years)] if years else [],
            }
        )
    return out


def _series_group(conn: sqlite3.Connection, group_id: int) -> sqlite3.Row:
    g = _group_or_404(conn, group_id)
    _series_cards(conn, g)
    return g


@router.get("/groups/{group_id}/matches")
def series_matches(group_id: int, q: str | None = None, conn: sqlite3.Connection = Depends(get_conn)):
    """Wikidata candidates for a show, best first (`q` overrides the show's name)."""
    g = _series_group(conn, group_id)
    title = (q or g["name"]).strip()
    try:
        cands = online.search_series(title)
    except online.OnlineError as exc:
        raise HTTPException(502, str(exc)) from exc
    return {"query": title, "candidates": [c.to_dict() for c in cands]}


@router.put("/groups/{group_id}/match")
def set_series_match(group_id: int, body: dict = Body(...), conn: sqlite3.Connection = Depends(get_conn)):
    """Apply a candidate from /matches to the show and its episodes (`{candidate}`)."""
    _series_group(conn, group_id)
    c = body.get("candidate") or {}
    if not re.fullmatch(r"wikidata:Q\d+", str(c.get("id", ""))) or not c.get("title"):
        raise HTTPException(400, "candidate with a wikidata id and a title is required")
    cand = online.Candidate(
        id=c["id"], title=str(c["title"])[:300], original_title=c.get("original_title"), year=None,
        directors=[str(d)[:200] for d in c.get("directors") or []][:10], kind="series",
    )  # fmt: skip
    try:
        episodes = online.series_episodes(cand.id.split(":", 1)[1])
    except online.OnlineError as exc:
        raise HTTPException(502, str(exc)) from exc
    found = online.apply_series(conn, group_id, cand, episodes)
    collection.invalidate()
    return {"external_id": cand.id, "episodes": found}


@router.delete("/groups/{group_id}/match", status_code=204)
def clear_series_match(group_id: int, conn: sqlite3.Connection = Depends(get_conn)):
    _series_group(conn, group_id)
    online.unmatch_series(conn, group_id)
    collection.invalidate()
    return Response(status_code=204)


@router.get("/groups/{group_id}/evolution")
def group_evolution(
    group_id: int, season: int | None = Query(None, ge=0), conn: sqlite3.Connection = Depends(get_conn)
):
    g = _group_or_404(conn, group_id)
    pos = _positions(conn, group_id)
    cards = _ordered(g, [c for c in queries.film_cards(conn) if c["id"] in pos], pos)
    if season is not None:
        _series_cards(conn, g)  # 400 unless the group is a show
        cards = [c for c in cards if (c["season"] or 0) == season]
    analyzed = [c for c in cards if c["tier"]]
    c = collection.load(conn)
    members = []
    for card in analyzed:
        i = c.index(card["id"])
        members.append(
            evolution.Member(
                film_id=card["id"],
                title=card["title"] + (f" ({card['year']})" if card["year"] else ""),
                year=card["year"],
                directors=card["directors"],
                values={k: v for k, v in card["metrics"].items() if v is not None},
                hist=c.hist[i].astype(np.float64) if i is not None else None,
                cell_lab=c.cell_lab[i].astype(np.float64) if i is not None else None,
            )
        )
    full = queries.measurements(conn, [_analysis_id(conn, card["id"]) for card in analyzed], full=True)
    return {
        "group": {"id": g["id"], "kind": g["kind"], "name": g["name"], "source": g["source"]},
        "films": [
            {**card, "metrics_full": full.get(_analysis_id(conn, card["id"]), {})} for card in analyzed
        ],
        "pending": [card for card in cards if not card["tier"]],
        "series": {
            k: [m.values.get(k) for m in members] for k in (*DESCRIPTOR_METRICS, "cut_rate", "shot_length")
        },
        "shifts": evolution.shifts(members),
        "eras": evolution.eras(members),
        "typical": evolution.typical_look(members),
    }


def _analysis_id(conn: sqlite3.Connection, film_id: int) -> int | None:
    rows = queries.film_rows(conn, film_id)
    return rows[0]["analysis_id"] if rows else None

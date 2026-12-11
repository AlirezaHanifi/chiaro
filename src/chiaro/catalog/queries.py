"""Read models for the API: film cards, film detail, groups (contracts/http-api.md shared objects).

Cards for the whole collection are built with a fixed number of set-based queries (no per-film
queries) so the library view stays fast at 2,000+ films (Constitution V).
"""

from __future__ import annotations

import json
import sqlite3
from collections import defaultdict
from pathlib import Path

import numpy as np

from chiaro.analysis import pipeline
from chiaro.analysis.metrics import REGISTRY
from chiaro.analysis.pipeline import TIER_RANK, VERSIONS
from chiaro.color import oklab
from chiaro.color.vocabulary import N_CELLS, cells

PALETTE_ON_CARD = 6


def _still_url(fingerprint: str, name: str) -> str:
    return f"/stills/{fingerprint}/{name}"


def _groups_by_film(conn: sqlite3.Connection) -> dict[int, list[dict]]:
    out: dict[int, list[dict]] = defaultdict(list)
    for r in conn.execute(
        """SELECT gm.film_id, g.id, g.kind, g.name, gm.source FROM group_members gm
           JOIN groups g ON g.id = gm.group_id ORDER BY g.kind, g.name"""
    ):
        out[r["film_id"]].append({"id": r["id"], "kind": r["kind"], "name": r["name"], "source": r["source"]})
    return out


def _jobs_by_media(conn: sqlite3.Connection) -> dict[int, list[sqlite3.Row]]:
    out: dict[int, list[sqlite3.Row]] = defaultdict(list)
    for r in conn.execute(
        """SELECT * FROM jobs WHERE state IN ('queued', 'running')
           OR id IN (SELECT MAX(id) FROM jobs GROUP BY media_id, kind)"""
    ):
        out[r["media_id"]].append(r)
    return out


def _status(row: sqlite3.Row, jobs: list[sqlite3.Row]) -> tuple[str, float | None, str | None]:
    """(status, progress, error) for a film card."""
    running = [j for j in jobs if j["state"] == "running"]
    queued = [j for j in jobs if j["state"] == "queued"]
    failed = [j for j in jobs if j["state"] == "failed"]
    tier = row["tier"]
    if not row["present"]:
        return ("offline", None, None)
    if running:
        j = running[0]
        return ("analyzing" if not tier else f"{tier}+{j['kind']}", float(j["progress"]), None)
    if tier:
        return (tier, None, None)
    if queued:
        return ("queued", None, None)
    if failed:
        return ("failed", None, failed[-1]["error"])
    return ("pending", None, None)


def film_rows(conn: sqlite3.Connection, film_id: int | None = None) -> list[sqlite3.Row]:
    sql = """
        SELECT f.*, m.id AS media_id, m.fingerprint, m.path, m.present, m.probe_json, m.ignored_reason,
               a.id AS analysis_id, a.tier, a.version AS analysis_version, a.summary_json, a.flags,
               a.finished_at AS analyzed_at
        FROM films f
        LEFT JOIN media_files m ON m.id = COALESCE(
            f.primary_media_id,
            (SELECT id FROM media_files mm WHERE mm.film_id = f.id AND mm.ignored_reason IS NULL
             ORDER BY mm.present DESC, mm.size DESC LIMIT 1))
        LEFT JOIN analyses a ON a.id = m.current_analysis_id
        WHERE m.id IS NOT NULL AND m.ignored_reason IS NULL
    """
    if film_id is not None:
        return conn.execute(sql + " AND f.id = ?", (film_id,)).fetchall()
    return conn.execute(sql).fetchall()


def measurements(conn: sqlite3.Connection, analysis_ids: list[int], full: bool = False) -> dict[int, dict]:
    out: dict[int, dict] = defaultdict(dict)
    if not analysis_ids:
        return out
    # Chunk to stay under SQLite's variable limit.
    for i in range(0, len(analysis_ids), 900):
        chunk = analysis_ids[i : i + 900]
        for r in conn.execute(
            f"SELECT * FROM measurements WHERE analysis_id IN ({','.join('?' * len(chunk))})", chunk
        ):
            if full:
                out[r["analysis_id"]][r["metric"]] = {
                    "value": r["value"],
                    "p10": r["p10"],
                    "p50": r["p50"],
                    "p90": r["p90"],
                }
            else:
                out[r["analysis_id"]][r["metric"]] = r["value"]
    return out


def _card(row: sqlite3.Row, values: dict, groups: list[dict], jobs: list[sqlite3.Row]) -> dict:
    summary = json.loads(row["summary_json"]) if row["summary_json"] else {}
    status, progress, error = _status(row, jobs)
    stale = row["tier"] is not None and VERSIONS.get(row["tier"]) != row["analysis_version"]
    fp = row["fingerprint"]
    stills = summary.get("stills") or 0
    return {
        "id": row["id"],
        "title": row["title"],
        "original_title": row["original_title"],
        "year": row["year"],
        "season": row["season"],
        "episode": row["episode"],
        "episode_title": row["episode_title"],
        "directors": [g["name"] for g in groups if g["kind"] == "director"],
        "franchises": [{"id": g["id"], "name": g["name"]} for g in groups if g["kind"] == "franchise"],
        "status": status,
        "progress": progress,
        "error": error,
        "tier": row["tier"],
        "stale": stale,
        "palette": [
            {k: p[k] for k in ("hex", "share", "name")} for p in summary.get("palette", [])[:PALETTE_ON_CARD]
        ],
        "metrics": {k: (round(v, 2) if v is not None else None) for k, v in values.items() if k in REGISTRY},
        "strip": summary.get("strip") or [],
        "flags": json.loads(row["flags"]) if row["flags"] else [],
        "still": _still_url(fp, f"still-{min(stills - 1, stills // 2):02d}.jpg") if stills else None,
        "duration": summary.get("duration"),
        "added_at": row["created_at"],
        "analyzed_at": row["analyzed_at"],
    }


def film_cards(conn: sqlite3.Connection) -> list[dict]:
    rows = film_rows(conn)
    vals = measurements(conn, [r["analysis_id"] for r in rows if r["analysis_id"]])
    groups = _groups_by_film(conn)
    jobs = _jobs_by_media(conn)
    return [
        _card(r, vals.get(r["analysis_id"], {}), groups.get(r["id"], []), jobs.get(r["media_id"], []))
        for r in rows
    ]


def film_card(conn: sqlite3.Connection, film_id: int) -> dict | None:
    rows = film_rows(conn, film_id)
    if not rows:
        return None
    r = rows[0]
    vals = measurements(conn, [r["analysis_id"]] if r["analysis_id"] else [])
    groups = _groups_by_film(conn).get(film_id, [])
    jobs = _jobs_by_media(conn).get(r["media_id"], [])
    return _card(r, vals.get(r["analysis_id"], {}), groups, jobs)


VOCABULARY_MIN_SHARE = 0.002


def _used_vocabulary(stored: sqlite3.Row | None) -> list[dict]:
    """The film's cells of the fixed vocabulary with at least 0.2% of its picture, dark to light.

    Colors are this film's own mean per cell (so a swatch matches what was on screen); names are the
    vocabulary's. Computed from the stored histogram, so older analyses need no re-run.
    """
    if not stored or not stored["hist"] or not stored["cell_lab"]:
        return []
    hist = np.frombuffer(stored["hist"], np.float32)
    lab = np.frombuffer(stored["cell_lab"], np.float32).reshape(N_CELLS, 3)
    used = np.flatnonzero(hist >= VOCABULARY_MIN_SHARE)
    used = used[np.argsort(lab[used, 0], kind="stable")]
    hexes = oklab.labs_to_hex(lab[used]) if len(used) else []
    names = cells()
    return [
        {"cell": int(c), "hex": hx, "name": names[int(c)].name, "share": round(float(hist[c]), 4)}
        for c, hx in zip(used, hexes, strict=True)
    ]


def film_detail(conn: sqlite3.Connection, data_dir: Path, film_id: int) -> dict | None:
    card = film_card(conn, film_id)
    if card is None:
        return None
    r = film_rows(conn, film_id)[0]
    summary = json.loads(r["summary_json"]) if r["summary_json"] else {}
    values = (
        measurements(conn, [r["analysis_id"]], full=True).get(r["analysis_id"], {})
        if r["analysis_id"]
        else {}
    )
    groups = _groups_by_film(conn).get(film_id, [])
    analyses = [
        {
            "id": a["id"],
            "tier": a["tier"],
            "version": a["version"],
            "status": a["status"],
            "finished_at": a["finished_at"],
            "elapsed_s": a["elapsed_s"],
            "samples": a["samples"],
            "flags": json.loads(a["flags"] or "[]"),
            "excluded": json.loads(a["excluded"] or "{}"),
            "error": a["error"],
            "current": a["id"] == r["analysis_id"],
        }
        for a in conn.execute("SELECT * FROM analyses WHERE media_id = ? ORDER BY id", (r["media_id"],))
    ]
    analyses.sort(key=lambda a: TIER_RANK.get(a["tier"], 0))
    media = [
        {
            "id": m["id"],
            "path": m["path"],
            "present": bool(m["present"]),
            "size": m["size"],
            "ignored_reason": m["ignored_reason"],
            "primary": m["id"] == r["media_id"],
            "info": json.loads(m["probe_json"]) if m["probe_json"] else None,
        }
        for m in conn.execute("SELECT * FROM media_files WHERE film_id = ? ORDER BY id", (film_id,))
    ]
    stored = (
        conn.execute(
            "SELECT hist, cell_lab, artifact_dir FROM analyses WHERE id = ?", (r["analysis_id"],)
        ).fetchone()
        if r["analysis_id"]
        else None
    )
    looks = pipeline.load_looks(data_dir, stored["artifact_dir"]) if stored and stored["artifact_dir"] else {}
    palettes = {p["t"]: p["palette"] for p in looks.get("still_palettes") or []}
    stills_dir = data_dir / "stills" / r["fingerprint"]
    stills = []
    if (stills_dir / "stills.json").exists():
        for s in json.loads((stills_dir / "stills.json").read_text()):
            still = {"url": _still_url(r["fingerprint"], s["file"]), "t": s["t"]}
            if s["t"] in palettes:
                still["palette"] = palettes[s["t"]]
            stills.append(still)
    sprite = None
    if (stills_dir / "sprite.json").exists():
        sprite = json.loads((stills_dir / "sprite.json").read_text())
        sprite["url"] = _still_url(r["fingerprint"], sprite.pop("file"))
    return {
        **card,
        "genres": json.loads(r["genres"] or "[]"),
        "provenance": json.loads(r["provenance"] or "{}"),
        "original_title": r["original_title"],
        "external": (
            {
                "id": r["external_id"],
                "url": "https://www.wikidata.org/wiki/" + r["external_id"].split(":", 1)[1],
            }
            if r["external_id"]
            else None
        ),
        "groups": groups,
        "metrics_full": values,
        "palette": summary.get("palette", []),
        "hue": summary.get("hue", []),
        "exclusions": summary.get("exclusions"),
        "cuts": summary.get("cuts"),
        "stills": stills,
        "moods": (looks.get("moods") or {}).get("moods", []),
        "mood_bins": (looks.get("moods") or {}).get("bins"),
        "vocabulary": _used_vocabulary(stored),
        "sprite": sprite,
        "analyses": analyses,
        "analysis": next((a for a in analyses if a["current"]), None),
        "media": media,
    }

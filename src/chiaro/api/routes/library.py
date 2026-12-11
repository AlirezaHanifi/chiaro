"""Libraries, scanning and the analysis queue."""

from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Body, Depends, HTTPException, Response

from chiaro.catalog import libraries
from chiaro.db import utcnow
from chiaro.insights import collection
from chiaro.jobs import queue
from chiaro.settings import Settings

from ..deps import get_conn, runner

router = APIRouter(tags=["library"])


@router.get("/libraries")
def list_libraries(conn: sqlite3.Connection = Depends(get_conn)):
    return libraries.listing(conn)


@router.post("/libraries", status_code=201)
def add_library(body: dict = Body(...), conn: sqlite3.Connection = Depends(get_conn), r=Depends(runner)):
    """Watch folders or single film files: `{path}` or `{paths: [...]}`.

    With `path`, answers the new source (409 if it is already watched). With `paths`, answers
    `{added, already, errors}` so a multi-selection is never refused as a whole.
    """
    many = body.get("paths")
    paths = [
        str(p).strip()
        for p in (many if isinstance(many, list) else [body.get("path")])
        if p and str(p).strip()
    ]
    if not paths:
        raise HTTPException(400, "path is required")
    added, already, errors = [], [], []
    for path in paths:
        try:
            res = libraries.add(conn, path)
        except libraries.LibraryError as exc:
            errors.append({"path": path, "error": str(exc)})
            continue
        entry = {"id": res.id, "path": path, "covered_by": res.covered_by}
        if not res.created and libraries.include_path(conn, path):
            added.append({**entry, "included": True})  # picked by hand: count it even if it was screened out
            continue
        (added if res.created else already).append(entry)
    if added and body.get("review"):
        # Scan the new sources now, so the owner can check what was found before closing.
        from chiaro.jobs import planner
        from chiaro.library import scanner
        from chiaro.settings import Settings

        settings = Settings.load(conn)
        for lib_id in {a["id"] for a in added}:
            scanner.scan(conn, settings, lib_id)
        planner.plan(conn, settings)
    if added and r:
        r.request_scan()
    if many is None:
        if errors:
            raise HTTPException(400, errors[0]["error"])
        if already:
            inside = already[0]["covered_by"]
            raise HTTPException(409, f"already watched (inside {inside})" if inside else "already watched")
        return next(x for x in libraries.listing(conn) if x["id"] == added[0]["id"])
    out = {"added": added, "already": already, "errors": errors}
    if body.get("review"):
        out["review"] = libraries.review(conn, sorted({x["id"] for x in added + already}))
    return out


@router.get("/libraries/review")
def review(ids: str, conn: sqlite3.Connection = Depends(get_conn)):
    """The videos of these sources (`ids=1,2`) and what each became: for the add-films review."""
    try:
        lib_ids = [int(i) for i in ids.split(",") if i.strip()]
    except ValueError as exc:
        raise HTTPException(400, "ids must be numbers") from exc
    return libraries.review(conn, lib_ids)


@router.post("/media/{media_id}/exclude", status_code=202)
def exclude(media_id: int, conn: sqlite3.Connection = Depends(get_conn)):
    """Leave a video out of the library (kept across rescans; include undoes it)."""
    if not libraries.exclude(conn, media_id):
        raise HTTPException(404, "no video with that id")
    return {"excluded": True}


@router.delete("/libraries/{library_id}", status_code=204)
def remove_library(library_id: int, forget: bool = False, conn: sqlite3.Connection = Depends(get_conn)):
    """Stop watching a source; its films and analyses are kept (offline) unless `forget=true`."""
    if not libraries.remove(conn, library_id, forget=forget):
        raise HTTPException(404, "library not found")
    collection.invalidate()
    return Response(status_code=204)


@router.get("/libraries/{library_id}/ignored")
def ignored(library_id: int, conn: sqlite3.Connection = Depends(get_conn)):
    return libraries.ignored_files(conn, library_id)


@router.post("/media/{media_id}/include", status_code=202)
def include(media_id: int, conn: sqlite3.Connection = Depends(get_conn), r=Depends(runner)):
    """Count an ignored video as a film (kept across rescans)."""
    if not libraries.include(conn, media_id):
        raise HTTPException(404, "no ignored, readable video with that id")
    if r:
        r.request_scan()
    return {"included": True}


@router.post("/scan", status_code=202)
def scan(body: dict | None = Body(None), r=Depends(runner)):
    if r is None:
        raise HTTPException(409, "no background runner in this process")
    r.request_scan()
    return {"started": True}


@router.get("/jobs")
def jobs(conn: sqlite3.Connection = Depends(get_conn), r=Depends(runner)):
    s = Settings.load(conn)
    running = conn.execute(
        """SELECT j.*, f.id AS film_id, f.title, f.year FROM jobs j
           JOIN media_files m ON m.id = j.media_id LEFT JOIN films f ON f.id = m.film_id
           WHERE j.state = 'running' ORDER BY j.updated_at"""
    ).fetchall()
    failed = conn.execute(
        """SELECT j.*, f.id AS film_id, f.title, f.year FROM jobs j
           JOIN media_files m ON m.id = j.media_id LEFT JOIN films f ON f.id = m.film_id
           WHERE j.state = 'failed' ORDER BY j.updated_at DESC LIMIT 100"""
    ).fetchall()
    queued = conn.execute(
        """SELECT j.*, f.id AS film_id, f.title, f.year FROM jobs j
           JOIN media_files m ON m.id = j.media_id LEFT JOIN films f ON f.id = m.film_id
           WHERE j.state = 'queued' ORDER BY j.priority DESC, j.id LIMIT 20"""
    ).fetchall()
    recent = conn.execute(
        """SELECT tier, COUNT(*) AS n, AVG(elapsed_s) AS avg_s FROM analyses
           WHERE status = 'done' AND finished_at >= datetime('now', '-1 hour') GROUP BY tier"""
    ).fetchall()
    tiers = conn.execute(
        """SELECT a.tier, COUNT(*) AS n FROM films f JOIN media_files m ON m.id = f.primary_media_id
           JOIN analyses a ON a.id = m.current_analysis_id GROUP BY a.tier"""
    ).fetchall()

    def film(row):
        return {"id": row["film_id"], "title": row["title"], "year": row["year"]}

    return {
        "paused": s.paused,
        "workers": r.workers() if r else s.effective_workers,
        "scanning": bool(r and r.scanning),
        "last_scan": r.last_scan_report if r else None,
        "counts": queue.counts(conn),
        "coverage": {row["tier"]: row["n"] for row in tiers},
        "films": conn.execute("SELECT COUNT(*) FROM films").fetchone()[0],
        "running": [
            {
                "id": j["id"],
                "kind": j["kind"],
                "film": film(j),
                "progress": j["progress"],
                "attempts": j["attempts"],
                "updated_at": j["updated_at"],
            }
            for j in running
        ],
        "queued": [
            {"id": j["id"], "kind": j["kind"], "film": film(j), "priority": j["priority"]} for j in queued
        ],
        "failed": [
            {
                "id": j["id"],
                "kind": j["kind"],
                "film": film(j),
                "error": j["error"],
                "attempts": j["attempts"],
                "updated_at": j["updated_at"],
            }
            for j in failed
        ],
        "throughput": {
            row["tier"]: {"last_hour": row["n"], "avg_seconds": round(row["avg_s"] or 0, 1)} for row in recent
        },
        "now": utcnow(),
    }


def _set_paused(conn: sqlite3.Connection, paused: bool, r) -> None:
    s = Settings.load(conn)
    s.paused = paused
    s.save(conn)
    if r:
        r.wake()


@router.post("/jobs/pause", status_code=202)
def pause(conn: sqlite3.Connection = Depends(get_conn), r=Depends(runner)):
    _set_paused(conn, True, r)
    return {"paused": True}


@router.post("/jobs/resume", status_code=202)
def resume(conn: sqlite3.Connection = Depends(get_conn), r=Depends(runner)):
    _set_paused(conn, False, r)
    return {"paused": False}


@router.post("/jobs/{job_id}/retry", status_code=202)
def retry(job_id: int, conn: sqlite3.Connection = Depends(get_conn), r=Depends(runner)):
    if conn.execute("SELECT 1 FROM jobs WHERE id = ?", (job_id,)).fetchone() is None:
        raise HTTPException(404, "job not found")
    if not queue.retry(conn, job_id):
        raise HTTPException(409, "job is not failed or is already queued")
    if r:
        r.wake()
    return {"queued": True}

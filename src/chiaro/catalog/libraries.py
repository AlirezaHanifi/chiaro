"""Sources: the folders and single film files Chiaro watches (read-only).

A source is a folder (scanned recursively) or one video file added on its own. Removing a source
stops watching it but keeps its films and their analyses: they show as offline, and come back,
results intact, when the same files are added again from anywhere (files are matched by content
fingerprint, not by path). ``forget=True`` deletes them instead.
"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from pathlib import Path

from chiaro.db import Tx, utcnow
from chiaro.library.naming import VIDEO_EXTENSIONS

from . import metadata


class LibraryError(ValueError):
    pass


@dataclass
class Added:
    id: int
    created: bool  # False when the path was already watched (by itself or by a folder above it)
    covered_by: str | None = None  # the folder that already watches it, if any


def _kind(p: Path) -> str:
    if p.is_dir():
        return "folder"
    if p.is_file():
        if p.suffix.lower() not in VIDEO_EXTENSIONS:
            raise LibraryError(f"not a video file: {p.name}")
        return "file"
    raise LibraryError(f"no such file or folder: {p}")


def add(conn: sqlite3.Connection, path: str | Path) -> Added:
    """Watch a folder or a single film file. Adding a folder absorbs sources inside it."""
    p = Path(path).expanduser()
    kind = _kind(p)
    p = p.resolve()
    rows = conn.execute("SELECT id, path, kind, enabled FROM libraries").fetchall()
    for r in rows:
        other = Path(r["path"])
        if r["enabled"] and r["kind"] == "folder" and other in p.parents:
            return Added(int(r["id"]), False, str(other))
        if other == p:
            if r["enabled"]:
                return Added(int(r["id"]), False)
            conn.execute("UPDATE libraries SET enabled = 1, kind = ? WHERE id = ?", (kind, r["id"]))
            if kind == "folder":
                _absorb(conn, int(r["id"]), p, rows)
            return Added(int(r["id"]), True)
    cur = conn.execute(
        "INSERT INTO libraries (path, kind, added_at) VALUES (?, ?, ?)", (str(p), kind, utcnow())
    )
    new_id = int(cur.lastrowid)
    if kind == "folder":
        _absorb(conn, new_id, p, rows)
    return Added(new_id, True)


def _absorb(conn: sqlite3.Connection, into: int, folder: Path, rows: list[sqlite3.Row]) -> None:
    """Move sources inside `folder` (and their films) under the new folder source."""
    for r in rows:
        if r["id"] != into and folder in Path(r["path"]).parents:
            conn.execute("UPDATE media_files SET library_id = ? WHERE library_id = ?", (into, r["id"]))
            conn.execute("DELETE FROM libraries WHERE id = ?", (r["id"],))


def remove(conn: sqlite3.Connection, library_id: int, forget: bool = False) -> bool:
    """Stop watching a source. Its films stay (offline) unless `forget`."""
    with Tx(conn):
        if forget:
            cur = conn.execute("DELETE FROM libraries WHERE id = ?", (library_id,))
            if cur.rowcount:
                metadata.cleanup(conn)
        else:
            cur = conn.execute("UPDATE libraries SET enabled = 0 WHERE id = ? AND enabled = 1", (library_id,))
            conn.execute("UPDATE media_files SET present = 0 WHERE library_id = ?", (library_id,))
            for (film_id,) in conn.execute(
                "SELECT DISTINCT film_id FROM media_files WHERE library_id = ? AND film_id IS NOT NULL",
                (library_id,),
            ).fetchall():
                metadata.refresh_primary_media(conn, film_id)
    return bool(cur.rowcount)


def listing(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        """SELECT l.*, (SELECT COUNT(*) FROM media_files m WHERE m.library_id = l.id AND m.present = 1
                         AND m.ignored_reason IS NULL) AS films,
                  (SELECT COUNT(*) FROM media_files m WHERE m.library_id = l.id AND m.present = 1
                         AND m.ignored_reason IS NOT NULL) AS ignored,
                  (SELECT COUNT(*) FROM media_files m WHERE m.library_id = l.id AND m.present = 0) AS offline
           FROM libraries l WHERE l.enabled = 1 ORDER BY l.kind DESC, l.path"""
    ).fetchall()
    return [
        {
            "id": r["id"],
            "path": r["path"],
            "kind": r["kind"],
            "enabled": bool(r["enabled"]),
            "reachable": Path(r["path"]).exists(),
            "added_at": r["added_at"],
            "last_scan_at": r["last_scan_at"],
            "files": r["films"],
            "ignored": r["ignored"],
            "offline": r["offline"],
        }
        for r in rows
    ]


IGNORE_REASONS = {
    "short": "shorter than the minimum length for a film",
    "sample": "looks like a sample or trailer",
    "extras": "inside an extras folder",
    "hidden": "hidden file",
    "unreadable": "FFmpeg could not read it",
    "excluded": "you chose not to add it",
}


def ignored_files(conn: sqlite3.Connection, library_id: int) -> list[dict]:
    import json

    rows = conn.execute(
        """SELECT id, path, ignored_reason, probe_json FROM media_files
           WHERE library_id = ? AND present = 1 AND ignored_reason IS NOT NULL ORDER BY path""",
        (library_id,),
    ).fetchall()
    return [
        {
            "id": r["id"],
            "path": r["path"],
            "name": Path(r["path"]).name,
            "reason": r["ignored_reason"],
            "explanation": IGNORE_REASONS.get(r["ignored_reason"], r["ignored_reason"]),
            "duration": json.loads(r["probe_json"] or "{}").get("duration"),
        }
        for r in rows
    ]


def include(conn: sqlite3.Connection, media_id: int) -> bool:
    """Count an ignored file as a film from now on (survives rescans)."""
    with Tx(conn):
        cur = conn.execute(
            "UPDATE media_files SET force_include = 1, ignored_reason = NULL"
            " WHERE id = ? AND COALESCE(ignored_reason, '') != 'unreadable'",
            (media_id,),
        )
    return bool(cur.rowcount)


def include_path(conn: sqlite3.Connection, path: str | Path) -> bool:
    """`include` by file path: True if that file was ignored and now counts."""
    row = conn.execute(
        "SELECT id FROM media_files WHERE path = ? AND ignored_reason IS NOT NULL",
        (str(Path(path).expanduser().resolve()),),
    ).fetchone()
    return bool(row) and include(conn, int(row["id"]))


def exclude(conn: sqlite3.Connection, media_id: int) -> bool:
    """Leave a video out of the library from now on (survives rescans; `include` undoes it)."""
    with Tx(conn):
        cur = conn.execute(
            "UPDATE media_files SET force_include = -1, ignored_reason = 'excluded' WHERE id = ?", (media_id,)
        )
        film = conn.execute("SELECT film_id FROM media_files WHERE id = ?", (media_id,)).fetchone()
        if film and film["film_id"]:
            metadata.refresh_primary_media(conn, film["film_id"])
    return bool(cur.rowcount)


def review(conn: sqlite3.Connection, library_ids: list[int]) -> list[dict]:
    """What these sources hold, for the owner to check right after adding them: each video, the
    film it became (title, year, directors and where each came from, Wikidata match), or why it
    was left out."""
    import json

    if not library_ids:
        return []
    marks = ",".join("?" * len(library_ids))
    rows = conn.execute(
        f"""SELECT m.id AS media_id, m.path, m.ignored_reason, m.probe_json, m.present,
                   f.id AS film_id, f.title, f.year, f.season, f.episode, f.external_id, f.provenance
            FROM media_files m LEFT JOIN films f ON f.id = m.film_id
            WHERE m.library_id IN ({marks}) ORDER BY m.ignored_reason IS NOT NULL, f.sort_title, m.path""",
        library_ids,
    ).fetchall()
    out = []
    for r in rows:
        probe = json.loads(r["probe_json"]) if r["probe_json"] else {}
        ext = r["external_id"]
        out.append(
            {
                "media_id": r["media_id"],
                "file": Path(r["path"]).name,
                "path": r["path"],
                "duration": probe.get("duration"),
                "ignored": r["ignored_reason"],
                "explanation": IGNORE_REASONS.get(r["ignored_reason"]) if r["ignored_reason"] else None,
                "film_id": None if r["ignored_reason"] else r["film_id"],
                "title": r["title"],
                "year": r["year"],
                "season": r["season"],
                "episode": r["episode"],
                "directors": metadata.directors(conn, r["film_id"]) if r["film_id"] else [],
                "provenance": json.loads(r["provenance"] or "{}") if r["film_id"] else {},
                # None: not looked up yet; "": looked up, no clear match; else the Wikidata id.
                "match": None
                if ext is None
                else {"state": "unsure"}
                if ext == ""
                else {
                    "state": "matched",
                    "id": ext,
                    "url": "https://www.wikidata.org/wiki/" + ext.split(":")[-1],
                },
            }
        )
    return out

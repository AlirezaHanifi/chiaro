"""Film metadata and group membership with provenance (research.md R9).

Every field remembers where its value came from. A source may only overwrite a value set by an equal
or lower-ranked source, so re-scans refresh names and NFO data but never undo the owner's edits.
"""

from __future__ import annotations

import json
import sqlite3
from collections.abc import Iterable

from chiaro.db import utcnow
from chiaro.library.naming import normalize, sort_title

RANK = {"filename": 0, "probe": 0, "folder": 1, "online": 2, "nfo": 3, "user": 4}
FIELDS = ("title", "original_title", "year", "genres", "episode_title")


def _provenance(row: sqlite3.Row) -> dict[str, str]:
    return json.loads(row["provenance"] or "{}")


def find_film(conn: sqlite3.Connection, title: str, year: int | None) -> int | None:
    key = normalize(title)
    rows = conn.execute("SELECT id, title, original_title, year FROM films WHERE year IS ? OR ? IS NULL OR year IS NULL",
                        (year, year)).fetchall()  # fmt: skip
    for r in rows:
        if (
            key
            and key in (normalize(r["title"]), normalize(r["original_title"] or ""))
            and (r["year"] == year or r["year"] is None or year is None)
        ):
            return int(r["id"])
    return None


def create_film(conn: sqlite3.Connection, title: str, year: int | None, source: str) -> int:
    now = utcnow()
    prov = {"title": source}
    if year is not None:
        prov["year"] = source
    cur = conn.execute(
        "INSERT INTO films (title, sort_title, year, provenance, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        (title, sort_title(title), year, json.dumps(prov), now, now),
    )
    return int(cur.lastrowid)


def apply(conn: sqlite3.Connection, film_id: int, values: dict, source: str) -> bool:
    """Set fields from `source` where allowed; returns True if anything changed."""
    row = conn.execute("SELECT * FROM films WHERE id = ?", (film_id,)).fetchone()
    if row is None:
        return False
    prov = _provenance(row)
    changes: dict = {}
    for key, value in values.items():
        if key not in FIELDS or value in (None, "", []):
            continue
        current = prov.get(key)
        if current is not None and RANK[current] > RANK[source]:
            continue
        stored = json.dumps(value) if key == "genres" else value
        if row[key] != stored or current != source:
            changes[key] = stored
            prov[key] = source
    if not changes:
        return False
    if "title" in changes:
        changes["sort_title"] = sort_title(changes["title"])
    changes["provenance"] = json.dumps(prov)
    changes["updated_at"] = utcnow()
    sets = ", ".join(f"{k} = ?" for k in changes)
    conn.execute(f"UPDATE films SET {sets} WHERE id = ?", (*changes.values(), film_id))
    return True


def ensure_group(conn: sqlite3.Connection, kind: str, name: str, source: str) -> int:
    row = conn.execute(
        "SELECT id FROM groups WHERE kind = ? AND name = ? COLLATE NOCASE", (kind, name)
    ).fetchone()
    if row:
        return int(row["id"])
    cur = conn.execute(
        "INSERT INTO groups (kind, name, source, created_at) VALUES (?, ?, ?, ?)",
        (kind, name, source, utcnow()),
    )
    return int(cur.lastrowid)


def set_memberships(
    conn: sqlite3.Connection, film_id: int, kind: str, names: Iterable[str], source: str
) -> bool:
    """Replace the film's `kind` groups set by `source` (or lower), unless a higher source set them."""
    names = [n.strip() for n in names if n and n.strip()]
    current = conn.execute(
        """SELECT gm.group_id, gm.source, g.name FROM group_members gm JOIN groups g ON g.id = gm.group_id
           WHERE gm.film_id = ? AND g.kind = ?""",
        (film_id, kind),
    ).fetchall()
    if any(RANK.get(r["source"], 0) > RANK[source] for r in current):
        return False
    have = {r["name"].casefold() for r in current}
    if have == {n.casefold() for n in names} and all(r["source"] == source for r in current):
        return False
    for r in current:
        conn.execute("DELETE FROM group_members WHERE group_id = ? AND film_id = ?", (r["group_id"], film_id))
    for n in names:
        gid = ensure_group(conn, kind, n, source)
        conn.execute(
            "INSERT OR IGNORE INTO group_members (group_id, film_id, source) VALUES (?, ?, ?)",
            (gid, film_id, source),
        )
    return True


def directors(conn: sqlite3.Connection, film_id: int) -> list[str]:
    rows = conn.execute(
        """SELECT g.name FROM group_members gm JOIN groups g ON g.id = gm.group_id
           WHERE gm.film_id = ? AND g.kind = 'director' ORDER BY g.name""",
        (film_id,),
    ).fetchall()
    return [r["name"] for r in rows]


def refresh_primary_media(conn: sqlite3.Connection, film_id: int) -> None:
    """Primary = present, not ignored, highest resolution, then largest file."""
    rows = conn.execute(
        "SELECT id, size, probe_json FROM media_files WHERE film_id = ? AND present = 1 AND ignored_reason IS NULL",
        (film_id,),
    ).fetchall()

    def key(r):
        info = json.loads(r["probe_json"] or "{}")
        return (int(info.get("width", 0)) * int(info.get("height", 0)), r["size"])

    best = max(rows, key=key, default=None)
    conn.execute(
        "UPDATE films SET primary_media_id = ? WHERE id = ?", (best["id"] if best else None, film_id)
    )


def cleanup(conn: sqlite3.Connection) -> None:
    """Drop films with no media at all and inferred groups with no members."""
    conn.execute(
        "DELETE FROM films WHERE id NOT IN (SELECT film_id FROM media_files WHERE film_id IS NOT NULL)"
    )
    conn.execute(
        "DELETE FROM groups WHERE kind != 'custom' AND id NOT IN (SELECT DISTINCT group_id FROM group_members)"
    )

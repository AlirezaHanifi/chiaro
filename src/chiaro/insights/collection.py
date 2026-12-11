"""Collection-wide vectors (histograms, cell colors, arcs, metric values) loaded in one query and
cached until the set of current analyses changes."""

from __future__ import annotations

import sqlite3
import threading
from dataclasses import dataclass, field

import numpy as np

from chiaro.analysis.metrics import DESCRIPTOR_METRICS
from chiaro.color.vocabulary import N_CELLS


@dataclass
class Collection:
    key: tuple
    film_ids: np.ndarray  # (n,)
    hist: np.ndarray  # (n, 200)
    cell_lab: np.ndarray  # (n, 200, 3)
    arc: np.ndarray  # (n, 12)
    values: np.ndarray  # (n, len(DESCRIPTOR_METRICS)) display units
    cache: dict = field(default_factory=dict)  # derived results (distances, MDS) keyed by name

    def index(self, film_id: int) -> int | None:
        hits = np.flatnonzero(self.film_ids == film_id)
        return int(hits[0]) if len(hits) else None

    def __len__(self) -> int:
        return len(self.film_ids)


_lock = threading.Lock()
_cached: Collection | None = None

_ROWS = """
    SELECT f.id AS film_id, a.id AS analysis_id, a.hist, a.cell_lab, a.arc
    FROM films f
    JOIN media_files m ON m.id = f.primary_media_id
    JOIN analyses a ON a.id = m.current_analysis_id
    WHERE a.status = 'done' AND a.hist IS NOT NULL
    ORDER BY f.id
"""


def _state_key(conn: sqlite3.Connection) -> tuple:
    r = conn.execute(
        """SELECT COUNT(*), COALESCE(SUM(m.current_analysis_id), 0), COALESCE(SUM(f.id * m.current_analysis_id), 0)
           FROM films f JOIN media_files m ON m.id = f.primary_media_id WHERE m.current_analysis_id IS NOT NULL"""
    ).fetchone()
    db_file = conn.execute("PRAGMA database_list").fetchone()["file"]
    return (db_file, *tuple(r))


def load(conn: sqlite3.Connection) -> Collection:
    global _cached
    key = _state_key(conn)
    with _lock:
        if _cached is not None and _cached.key == key:
            return _cached
    rows = conn.execute(_ROWS).fetchall()
    n = len(rows)
    film_ids = np.array([r["film_id"] for r in rows], dtype=np.int64)
    hist = np.zeros((n, N_CELLS), dtype=np.float32)
    cell_lab = np.zeros((n, N_CELLS, 3), dtype=np.float32)
    arc = np.zeros((n, 12), dtype=np.float32)
    for i, r in enumerate(rows):
        hist[i] = np.frombuffer(r["hist"], np.float32)
        cell_lab[i] = np.frombuffer(r["cell_lab"], np.float32).reshape(N_CELLS, 3)
        arc[i] = np.frombuffer(r["arc"], np.float32)
    values = np.full((n, len(DESCRIPTOR_METRICS)), np.nan, dtype=np.float32)
    col = {k: j for j, k in enumerate(DESCRIPTOR_METRICS)}
    aid_to_row = {r["analysis_id"]: i for i, r in enumerate(rows)}
    ids = list(aid_to_row)
    for start in range(0, len(ids), 900):
        chunk = ids[start : start + 900]
        for m in conn.execute(
            f"SELECT analysis_id, metric, value FROM measurements WHERE analysis_id IN ({','.join('?' * len(chunk))})",
            chunk,
        ):
            if m["metric"] in col and m["value"] is not None:
                values[aid_to_row[m["analysis_id"]], col[m["metric"]]] = m["value"]
    coll = Collection(
        key=key, film_ids=film_ids, hist=hist, cell_lab=cell_lab, arc=arc, values=np.nan_to_num(values)
    )
    with _lock:
        _cached = coll
    return coll


def invalidate() -> None:
    global _cached
    with _lock:
        _cached = None

"""Durable job queue in SQLite with leases (research.md R8, data-model.md jobs).

States: queued → running → done | failed | cancelled. A running job holds a lease that its worker
renews while making progress; if the process dies, the lease expires and the job is re-queued
(up to MAX_ATTEMPTS). Claiming is a single IMMEDIATE transaction, so several processes may share it.
"""

from __future__ import annotations

import sqlite3
from datetime import UTC, datetime, timedelta

from chiaro.db import Tx, utcnow

MAX_ATTEMPTS = 3
LEASE_S = 120
PRIORITY = {"survey": 100, "deep": 10, "prioritized": 1000}


def _lease(seconds: float = LEASE_S) -> str:
    return (datetime.now(UTC) + timedelta(seconds=seconds)).isoformat(timespec="seconds")


def enqueue(conn: sqlite3.Connection, kind: str, media_id: int, priority: int | None = None) -> bool:
    """Queue a job unless an active one exists (then raise its priority if asked). True if created."""
    priority = PRIORITY[kind] if priority is None else priority
    now = utcnow()
    cur = conn.execute(
        """INSERT INTO jobs (kind, media_id, priority, state, created_at, updated_at)
           SELECT ?, ?, ?, 'queued', ?, ?
           WHERE NOT EXISTS (SELECT 1 FROM jobs WHERE kind = ? AND media_id = ? AND state IN ('queued', 'running'))""",
        (kind, media_id, priority, now, now, kind, media_id),
    )
    if cur.rowcount:
        return True
    conn.execute(
        "UPDATE jobs SET priority = MAX(priority, ?), updated_at = ? WHERE kind = ? AND media_id = ? AND state = 'queued'",
        (priority, now, kind, media_id),
    )
    return False


def claim(conn: sqlite3.Connection, kind: str | None = None) -> sqlite3.Row | None:
    with Tx(conn):
        row = conn.execute(
            """SELECT * FROM jobs j WHERE state = 'queued' AND (? IS NULL OR kind = ?)
                 AND NOT (kind = 'deep' AND EXISTS (SELECT 1 FROM jobs s WHERE s.media_id = j.media_id
                          AND s.kind = 'survey' AND s.state IN ('queued', 'running')))
               ORDER BY priority DESC, id LIMIT 1""",
            (kind, kind),
        ).fetchone()
        if row is None:
            return None
        conn.execute(
            """UPDATE jobs SET state = 'running', attempts = attempts + 1, progress = 0, lease_until = ?,
               error = NULL, updated_at = ? WHERE id = ?""",
            (_lease(), utcnow(), row["id"]),
        )
        return conn.execute("SELECT * FROM jobs WHERE id = ?", (row["id"],)).fetchone()


def heartbeat(conn: sqlite3.Connection, job_id: int, progress: float) -> None:
    conn.execute(
        "UPDATE jobs SET progress = ?, lease_until = ?, updated_at = ? WHERE id = ? AND state = 'running'",
        (round(progress, 4), _lease(), utcnow(), job_id),
    )


def finish(conn: sqlite3.Connection, job_id: int, error: str | None = None) -> str:
    """Mark done, or on error re-queue (attempts left) or fail. Returns the new state."""
    with Tx(conn):
        row = conn.execute("SELECT attempts, state FROM jobs WHERE id = ?", (job_id,)).fetchone()
        if row is None or row["state"] != "running":
            return row["state"] if row else "missing"
        if error is None:
            state = "done"
        elif row["attempts"] < MAX_ATTEMPTS and not error.startswith("MediaError"):
            state = "queued"  # transient failures get another try; unreadable media do not
        else:
            state = "failed"
        conn.execute(
            "UPDATE jobs SET state = ?, progress = ?, error = ?, lease_until = NULL, updated_at = ? WHERE id = ?",
            (state, 1.0 if state == "done" else 0.0, error, utcnow(), job_id),
        )
        return state


def recover(conn: sqlite3.Connection) -> int:
    """Re-queue running jobs whose lease expired (worker died); fail those out of attempts."""
    now = utcnow()
    with Tx(conn):
        expired = conn.execute(
            "SELECT id, attempts FROM jobs WHERE state = 'running' AND (lease_until IS NULL OR lease_until < ?)",
            (now,),
        ).fetchall()
        for r in expired:
            state = "queued" if r["attempts"] < MAX_ATTEMPTS else "failed"
            conn.execute(
                "UPDATE jobs SET state = ?, error = COALESCE(error, 'worker stopped unexpectedly'), lease_until = NULL, "
                "updated_at = ? WHERE id = ?",
                (state, now, r["id"]),
            )
    return len(expired)


def retry(conn: sqlite3.Connection, job_id: int) -> bool:
    with Tx(conn):
        row = conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
        if row is None or row["state"] not in ("failed", "cancelled"):
            return False
        active = conn.execute(
            "SELECT 1 FROM jobs WHERE kind = ? AND media_id = ? AND state IN ('queued', 'running')",
            (row["kind"], row["media_id"]),
        ).fetchone()
        if active:
            return False
        # Clear the failed analysis record so the planner and UI treat it as pending again.
        conn.execute(
            "DELETE FROM analyses WHERE media_id = ? AND tier = ? AND status = 'failed'",
            (row["media_id"], row["kind"]),
        )
        conn.execute(
            "UPDATE jobs SET state = 'queued', attempts = 0, error = NULL, progress = 0, updated_at = ? WHERE id = ?",
            (utcnow(), job_id),
        )
    return True


def counts(conn: sqlite3.Connection) -> dict[str, int]:
    out = {s: 0 for s in ("queued", "running", "done", "failed", "cancelled")}
    for r in conn.execute("SELECT state, COUNT(*) AS n FROM jobs GROUP BY state"):
        out[r["state"]] = r["n"]
    return out

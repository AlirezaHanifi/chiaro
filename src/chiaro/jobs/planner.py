"""Decide what needs analysis: one primary media file per film, survey first, deep later."""

from __future__ import annotations

import sqlite3

from chiaro.analysis.pipeline import VERSIONS
from chiaro.db import Tx
from chiaro.settings import Settings

from . import queue


def plan(conn: sqlite3.Connection, settings: Settings) -> int:
    """Enqueue missing work; returns how many jobs were created. Idempotent."""
    rows = conn.execute(
        """SELECT m.id AS media_id,
                  EXISTS (SELECT 1 FROM analyses a WHERE a.media_id = m.id AND a.tier = 'survey' AND a.version = ?)
                      AS has_survey,
                  EXISTS (SELECT 1 FROM analyses a WHERE a.media_id = m.id AND a.tier = 'survey' AND a.version = ?
                          AND a.status = 'done') AS survey_done,
                  EXISTS (SELECT 1 FROM analyses a WHERE a.media_id = m.id AND a.tier = 'deep' AND a.version = ?)
                      AS has_deep,
                  EXISTS (SELECT 1 FROM jobs j WHERE j.media_id = m.id AND j.kind = 'survey' AND j.state = 'failed')
                      AS survey_failed,
                  EXISTS (SELECT 1 FROM jobs j WHERE j.media_id = m.id AND j.kind = 'deep' AND j.state = 'failed')
                      AS deep_failed
           FROM films f JOIN media_files m ON m.id = f.primary_media_id
           WHERE m.present = 1 AND m.ignored_reason IS NULL""",
        (VERSIONS["survey"], VERSIONS["survey"], VERSIONS["deep"]),
    ).fetchall()
    created = 0
    with Tx(conn):
        for r in rows:
            if not r["has_survey"] and not r["survey_failed"]:
                created += queue.enqueue(conn, "survey", r["media_id"])
            elif settings.deep_auto and r["survey_done"] and not r["has_deep"] and not r["deep_failed"]:
                created += queue.enqueue(conn, "deep", r["media_id"])
    return created


def prioritize(conn: sqlite3.Connection, media_id: int) -> None:
    """Move a film to the front: survey now if missing, then deep (even when deep_auto is off)."""
    done = {
        r["tier"]
        for r in conn.execute(
            "SELECT tier, version FROM analyses WHERE media_id = ? AND status = 'done'", (media_id,)
        )
        if VERSIONS.get(r["tier"]) == r["version"]
    }
    with Tx(conn):
        if "survey" not in done:
            queue.enqueue(conn, "survey", media_id, queue.PRIORITY["prioritized"])
        if "deep" not in done:
            queue.enqueue(conn, "deep", media_id, queue.PRIORITY["prioritized"] - 1)


def reanalyze(conn: sqlite3.Connection, media_id: int, tier: str | None = None) -> None:
    tiers = [tier] if tier else ["survey", "deep"]
    with Tx(conn):
        for t in tiers:
            conn.execute(
                "DELETE FROM jobs WHERE media_id = ? AND kind = ? AND state IN ('failed', 'done')",
                (media_id, t),
            )
            queue.enqueue(conn, t, media_id, queue.PRIORITY["prioritized"] - (0 if t == "survey" else 1))

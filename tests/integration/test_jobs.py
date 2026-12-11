"""Durable queue: leases, retries, failures that don't block, and the runner end to end."""

from datetime import UTC, datetime, timedelta

import demo
from conftest import TEST_SETTINGS

from chiaro.catalog import libraries
from chiaro.jobs import planner, queue
from chiaro.jobs.runner import Runner
from chiaro.library import scanner


def _setup(tmp_path, conn, seconds=4):
    root = tmp_path / "lib"
    demo.build(root, seconds=seconds)
    libraries.add(conn, root)
    scanner.scan(conn, TEST_SETTINGS)
    return planner.plan(conn, TEST_SETTINGS)


def test_expired_lease_is_requeued_then_failed_after_max_attempts(tmp_path, conn):
    _setup(tmp_path, conn)
    for attempt in range(1, queue.MAX_ATTEMPTS + 1):
        job = queue.claim(conn)
        assert job["attempts"] == attempt
        past = (datetime.now(UTC) - timedelta(seconds=5)).isoformat(timespec="seconds")
        conn.execute("UPDATE jobs SET lease_until = ? WHERE id = ?", (past, job["id"]))
        assert queue.recover(conn) == 1
        state = conn.execute("SELECT state FROM jobs WHERE id = ?", (job["id"],)).fetchone()[0]
        # Same job comes back first (same priority, lowest id) until it runs out of attempts.
        assert state == ("queued" if attempt < queue.MAX_ATTEMPTS else "failed")


def test_failure_does_not_block_the_queue_and_can_be_retried(tmp_path, conn):
    _setup(tmp_path, conn)
    first = queue.claim(conn)
    assert queue.finish(conn, first["id"], "MediaError: corrupt") == "failed"
    second = queue.claim(conn)
    assert second["id"] != first["id"]
    assert queue.retry(conn, first["id"])
    assert conn.execute("SELECT state FROM jobs WHERE id = ?", (first["id"],)).fetchone()[0] == "queued"
    # Planner never re-queues a failed job by itself.
    queue.finish(conn, second["id"], "MediaError: corrupt")
    assert planner.plan(conn, TEST_SETTINGS) == 0


def test_enqueue_is_idempotent_and_raises_priority(tmp_path, conn):
    _setup(tmp_path, conn)
    media = conn.execute("SELECT media_id FROM jobs ORDER BY id DESC LIMIT 1").fetchone()[0]
    assert not queue.enqueue(conn, "survey", media)
    planner.prioritize(conn, media)
    top = queue.claim(conn)
    assert top["media_id"] == media and top["kind"] == "survey"
    # The prioritized film's deep job waits for its own survey, then goes first.
    assert queue.claim(conn)["kind"] == "survey"


def test_runner_drains_the_queue_with_worker_processes(tmp_path, data_dir, conn):
    created = _setup(tmp_path, conn, seconds=3)
    assert created == 6
    runner = Runner(data_dir, workers=2, rescan=False)
    try:
        runner.drain()
    finally:
        runner.stop()
    counts = queue.counts(conn)
    assert counts["failed"] == 0
    assert counts["queued"] == 0
    tiers = [
        r[0]
        for r in conn.execute(
            "SELECT a.tier FROM films f JOIN media_files m ON m.id = f.primary_media_id "
            "JOIN analyses a ON a.id = m.current_analysis_id"
        )
    ]
    assert sorted(tiers) == ["deep"] * 6  # survey first, then deep re-planned automatically

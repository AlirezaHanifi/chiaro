"""Run queued analyses in a process pool; re-plan and periodically re-scan (research.md R8).

The dispatcher is one thread in the server (or CLI) process. Analysis runs in separate processes so
NumPy work and FFmpeg pipes never block the API, and a crash in one film cannot take down the app.
"""

from __future__ import annotations

import logging
import multiprocessing as mp
import threading
import time
from concurrent.futures import Future, ProcessPoolExecutor
from pathlib import Path

from chiaro import db
from chiaro.library import scanner
from chiaro.settings import Settings

from . import planner, queue

log = logging.getLogger("chiaro.jobs")
HEARTBEAT_S = 3.0


def work(data_dir: str, job_id: int, media_id: int, kind: str) -> str | None:
    """Worker entry point (runs in a child process). Returns an error string or None."""
    from chiaro.analysis import pipeline

    conn = db.connect(Path(data_dir), migrate=False)
    last = 0.0

    def progress(p: float) -> None:
        nonlocal last
        now = time.monotonic()
        if now - last >= HEARTBEAT_S or p >= 1.0:
            last = now
            queue.heartbeat(conn, job_id, p)

    try:
        pipeline.run(Path(data_dir), media_id, kind, progress)
        return None
    except Exception as exc:
        return f"{type(exc).__name__}: {exc}"[:800]
    finally:
        conn.close()


class Runner:
    def __init__(
        self, data_dir: Path, workers: int | None = None, rescan: bool = True, only_kind: str | None = None
    ):
        self.data_dir = data_dir
        self.conn = db.connect(data_dir)
        self._workers_override = workers
        self._rescan = rescan
        self.only_kind = only_kind
        self._stop = threading.Event()
        self._wake = threading.Event()
        self._thread: threading.Thread | None = None
        self._pool: ProcessPoolExecutor | None = None
        self._running: dict[int, Future] = {}
        self._last_scan = 0.0
        self.scanning = False
        self.last_scan_report: dict | None = None
        self._hold = False  # stop claiming new jobs (used by drain's limit)

    # -- lifecycle -----------------------------------------------------------------------------
    def start(self) -> None:
        queue.recover(self.conn)
        self._thread = threading.Thread(target=self._loop, name="chiaro-dispatcher", daemon=True)
        self._thread.start()

    def stop(self, wait: bool = True) -> None:
        self._stop.set()
        self._wake.set()
        if self._thread:
            self._thread.join(timeout=10)
        if self._pool:
            self._pool.shutdown(wait=wait, cancel_futures=True)

    def wake(self) -> None:
        self._wake.set()

    def request_scan(self) -> None:
        self._last_scan = 0.0
        self._wake.set()

    @property
    def settings(self) -> Settings:
        return Settings.load(self.conn)

    def workers(self) -> int:
        return self._workers_override or self.settings.effective_workers

    # -- loop ------------------------------------------------------------------------------------
    def _ensure_pool(self, n: int) -> ProcessPoolExecutor:
        if self._pool is None or getattr(self._pool, "_chiaro_size", None) != n:
            if self._pool is not None and not self._running:
                self._pool.shutdown(wait=False)
                self._pool = None
            if self._pool is None:
                self._pool = ProcessPoolExecutor(n, mp_context=mp.get_context("spawn"), max_tasks_per_child=8)
                self._pool._chiaro_size = n  # type: ignore[attr-defined]
        return self._pool

    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                self.tick()
            except Exception:  # keep the dispatcher alive no matter what
                log.exception("dispatcher tick failed")
            self._wake.wait(timeout=2.0)
            self._wake.clear()

    def tick(self) -> None:
        settings = self.settings
        if self._rescan and time.monotonic() - self._last_scan > settings.rescan_minutes * 60:
            self.scan(settings)
        queue.recover(self.conn)
        for job_id, fut in list(self._running.items()):
            if fut.done():
                del self._running[job_id]
        if settings.paused or self._hold:
            return
        n = self.workers()
        while len(self._running) < n:
            job = queue.claim(self.conn, self.only_kind)
            if job is None:
                break
            pool = self._ensure_pool(n)
            fut = pool.submit(work, str(self.data_dir), job["id"], job["media_id"], job["kind"])
            fut.add_done_callback(lambda f, jid=job["id"]: self._done(jid, f))
            self._running[job["id"]] = fut

    def _queued(self) -> int:
        sql = "SELECT COUNT(*) FROM jobs WHERE state = 'queued'" + (" AND kind = ?" if self.only_kind else "")
        return self.conn.execute(sql, (self.only_kind,) if self.only_kind else ()).fetchone()[0]

    def scan(self, settings: Settings | None = None) -> dict:
        self.scanning = True
        try:
            settings = settings or self.settings
            report = scanner.scan(self.conn, settings)
            planned = planner.plan(self.conn, settings)
            if settings.match_online:
                from chiaro.catalog import online

                online.match_all(lambda: db.connect(self.data_dir, migrate=False))
            self.last_scan_report = {**report.to_dict(), "enqueued": planned, "finished_at": db.utcnow()}
            return self.last_scan_report
        finally:
            self._last_scan = time.monotonic()
            self.scanning = False

    def _done(self, job_id: int, fut: Future) -> None:
        conn = db.connect(self.data_dir, migrate=False)
        try:
            try:
                error = fut.result()
            except Exception as exc:  # worker process crashed
                error = f"WorkerCrash: {exc}"
            state = queue.finish(conn, job_id, error)
            if error:
                log.warning("job %s %s: %s", job_id, state, error)
            planner.plan(conn, Settings.load(conn))
        finally:
            conn.close()
        self._wake.set()

    def drain(self, limit: int | None = None, poll: float = 0.5) -> int:
        """Run until the queue is empty (CLI `analyze`). Returns jobs completed."""
        started: set[int] = set()
        while True:
            self.tick()
            started.update(self._running)
            self._hold = limit is not None and len(started) >= limit
            if not self._running and (self._hold or self._queued() == 0):
                self._hold = False
                return len(started)
            time.sleep(poll)

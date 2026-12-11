"""Command-line interface (contracts/cli.md)."""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys
import threading
import time
import webbrowser
from pathlib import Path

from chiaro import __version__, db
from chiaro.settings import Settings, resolve_data_dir

LOOPBACK = {"127.0.0.1", "localhost", "::1"}


def _out(obj, as_json: bool, human: str) -> None:
    print(json.dumps(obj, indent=2) if as_json else human)


def _running_chiaro(port: int) -> dict | None:
    """Health of a Chiaro already serving on this port, or None."""
    import urllib.request

    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1.0) as res:
            body = json.loads(res.read())
    except (OSError, ValueError):
        return None
    return body if isinstance(body, dict) and "data_dir" in body else None


def _port_free(host: str, port: int) -> bool:
    import socket

    with socket.socket(socket.AF_INET6 if ":" in host else socket.AF_INET) as sock:
        # Like uvicorn: a just-stopped server leaves TIME_WAIT connections that must not count as
        # "in use" (a live listener still does). On Windows the flag means something else.
        if os.name != "nt":
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind((host, port))
        except OSError:
            return False
    return True


def cmd_serve(args, data_dir: Path) -> int:
    import uvicorn

    from chiaro.api.app import create_app
    from chiaro.jobs.runner import Runner
    from chiaro.media.probe import ffmpeg_version

    if args.host not in LOOPBACK and not args.allow_remote:
        print(f"refusing to listen on {args.host}: Chiaro has no authentication. Use --allow-remote to override.",
              file=sys.stderr)  # fmt: skip
        return 2
    url = f"http://{'127.0.0.1' if args.host in LOOPBACK else args.host}:{args.port}/"
    if not _port_free(args.host, args.port):
        other = _running_chiaro(args.port)
        if other and Path(other["data_dir"]) == data_dir:
            print(f"Chiaro is already running at {url}", file=sys.stderr)
            if not args.no_open:
                webbrowser.open(url)
            return 0
        what = f"another Chiaro (data: {other['data_dir']})" if other else "another program"
        print(f"port {args.port} is in use by {what}. Try --port {args.port + 1}.", file=sys.stderr)
        return 2
    if ffmpeg_version() is None:
        print("warning: FFmpeg was not found on PATH, so films cannot be analyzed. "
              "Install it (macOS: `brew install ffmpeg`) and restart.", file=sys.stderr)  # fmt: skip
    runner = Runner(data_dir, workers=args.workers)
    app = create_app(data_dir, runner=runner, browse_folders=args.host in LOOPBACK)
    print(f"Chiaro {__version__} — {url}  (data: {data_dir})  Ctrl+C to stop", file=sys.stderr)
    if not args.no_open:
        threading.Timer(1.2, lambda: webbrowser.open(url)).start()
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")
    return 0


def cmd_library(args, data_dir: Path) -> int:
    from chiaro.catalog import libraries

    conn = db.connect(data_dir)
    if args.action == "add":
        failed = 0
        for path in args.path:
            try:
                res = libraries.add(conn, path)
            except libraries.LibraryError as exc:
                print(f"error: {exc}", file=sys.stderr)
                failed += 1
                continue
            where = Path(path).expanduser().resolve()
            if res.covered_by:
                print(f"already watched (inside {res.covered_by}): {where}")
            else:
                print(f"{'source' if res.created else 'already watched'} {res.id}: {where}")
        if failed:
            return 1
    elif args.action == "list":
        libs = libraries.listing(conn)
        if args.json:
            print(json.dumps(libs, indent=2))
        for lib in [] if args.json else libs:
            state = "" if lib["reachable"] else "  (not reachable)"
            print(
                f"{lib['id']:>3}  {lib['path']}  — {lib['files']} films, last scan {lib['last_scan_at'] or 'never'}{state}"
            )
        if not libs and not args.json:
            print("no libraries yet; add one with: chiaro library add PATH")
    elif args.action == "remove":
        if not libraries.remove(conn, args.id, forget=args.forget):
            print(f"error: no library {args.id}", file=sys.stderr)
            return 1
        print(f"{'forgot' if args.forget else 'stopped watching'} source {args.id}"
              + ("" if args.forget else " (its films and analyses are kept)"))  # fmt: skip
    return 0


def cmd_scan(args, data_dir: Path) -> int:
    from chiaro.jobs import planner
    from chiaro.library import scanner

    conn = db.connect(data_dir)
    settings = Settings.load(conn)
    t0 = time.monotonic()
    report = scanner.scan(conn, settings)
    planned = planner.plan(conn, settings)
    data = {**report.to_dict(), "enqueued": planned, "seconds": round(time.monotonic() - t0, 2)}
    human = (f"{report.films} films in {report.libraries} libraries ({report.files} video files): "
             f"{report.added} added, {report.changed} changed, {report.moved} moved, {report.missing} offline, "
             f"{report.ignored} ignored; {planned} analyses queued ({data['seconds']} s)")  # fmt: skip
    for err in report.errors:
        human += f"\n  ! {err}"
    _out(data, args.json, human)
    return 0


def cmd_analyze(args, data_dir: Path) -> int:
    from chiaro.jobs import planner, queue
    from chiaro.jobs.runner import Runner

    conn = db.connect(data_dir)
    settings = Settings.load(conn)
    # `--tier survey` runs only survey jobs; `deep` and `all` also run survey first where it is missing.
    settings.deep_auto = args.tier != "survey" or settings.deep_auto
    planner.plan(conn, settings)
    runner = Runner(
        data_dir, workers=args.workers, rescan=False, only_kind="survey" if args.tier == "survey" else None
    )
    queue.recover(conn)
    total = runner._queued()
    if total == 0:
        print("nothing to analyze")
        return 0
    print(f"analyzing ({total} jobs queued, {runner.workers()} workers)…", file=sys.stderr)
    stop = threading.Event()

    def report():
        while not stop.wait(2.0):
            running = conn.execute(
                """SELECT j.kind, j.progress, f.title FROM jobs j JOIN media_files m ON m.id = j.media_id
                   LEFT JOIN films f ON f.id = m.film_id WHERE j.state = 'running'"""
            ).fetchall()
            c = queue.counts(conn)
            line = " | ".join(f"{r['kind']} {r['title']} {r['progress'] * 100:3.0f}%" for r in running)
            print(f"\r[{c['done']} done, {c['queued']} queued, {c['failed']} failed] {line}"[:160].ljust(160),
                  end="", file=sys.stderr, flush=True)  # fmt: skip

    t = threading.Thread(target=report, daemon=True)
    t.start()
    t0 = time.monotonic()
    try:
        done = runner.drain(limit=args.limit)
    except KeyboardInterrupt:
        print("\ninterrupted; running jobs will be retried next time", file=sys.stderr)
        runner.stop(wait=False)
        return 1
    finally:
        stop.set()
    runner.stop()
    c = queue.counts(conn)
    print(
        f"\nfinished {done} jobs in {time.monotonic() - t0:.0f} s ({c['failed']} failed in total)",
        file=sys.stderr,
    )
    return 0


def cmd_status(args, data_dir: Path) -> int:
    from chiaro.catalog import libraries
    from chiaro.jobs import queue

    conn = db.connect(data_dir)
    films = conn.execute("SELECT COUNT(*) FROM films").fetchone()[0]
    tiers = {r["tier"]: r["n"] for r in conn.execute(
        """SELECT a.tier, COUNT(*) AS n FROM films f JOIN media_files m ON m.id = f.primary_media_id
           JOIN analyses a ON a.id = m.current_analysis_id GROUP BY a.tier""")}  # fmt: skip
    failures = [dict(r) for r in conn.execute(
        """SELECT j.id, j.kind, f.title, j.error FROM jobs j JOIN media_files m ON m.id = j.media_id
           LEFT JOIN films f ON f.id = m.film_id WHERE j.state = 'failed'""")]  # fmt: skip
    data = {"data_dir": str(data_dir), "libraries": libraries.listing(conn), "films": films, "analyzed": tiers,
            "jobs": queue.counts(conn), "failures": failures}  # fmt: skip
    human = (f"data: {data_dir}\nlibraries: {len(data['libraries'])}  films: {films}  "
             f"survey: {tiers.get('survey', 0)}  deep: {tiers.get('deep', 0)}\n"
             f"jobs: {json.dumps(data['jobs'])}")  # fmt: skip
    for f in failures:
        human += f"\n  failed {f['kind']} #{f['id']} {f['title']}: {f['error']}"
    _out(data, args.json, human)
    return 0


def cmd_metrics(args, data_dir: Path) -> int:
    from chiaro.analysis.metrics import REGISTRY, as_list

    if args.json:
        print(json.dumps(as_list(), indent=2))
        return 0
    for m in REGISTRY.values():
        print(f"{m.name} [{m.key}] ({m.unit}, {m.tier})\n  {m.definition}\n  {m.direction}\n")
    return 0


def cmd_doctor(args, data_dir: Path) -> int:
    from chiaro.media.probe import binary, ffmpeg_version

    ok = True
    for tool in ("ffmpeg", "ffprobe"):
        try:
            print(f"✓ {tool}: {binary(tool)}")
        except Exception as exc:
            ok = False
            print(f"✗ {tool}: {exc}")
    print(f"  ffmpeg version: {ffmpeg_version()}")
    probe_file = data_dir / ".write-test"
    try:
        probe_file.write_text("ok")
        probe_file.unlink()
        print(f"✓ data dir writable: {data_dir}")
    except OSError as exc:
        ok = False
        print(f"✗ data dir not writable: {data_dir} ({exc})")
    try:
        conn = db.connect(data_dir)
        version = conn.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0]
        print(f"✓ database schema version {version}")
    except Exception as exc:
        ok = False
        print(f"✗ database: {exc}")
    print(f"  CPU cores: {os.cpu_count()}, default workers: {Settings().effective_workers}")
    return 0 if ok else 1


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="chiaro", description="Visual intelligence for your film collection.")
    p.add_argument("--data-dir", help="where Chiaro keeps its catalog and artifacts (env: CHIARO_DATA_DIR)")
    p.add_argument("--version", action="version", version=f"chiaro {__version__}")
    p.add_argument("-v", "--verbose", action="store_true")
    sub = p.add_subparsers(dest="command")

    s = sub.add_parser("serve", help="run the dashboard and background analysis (the default command)")
    s.add_argument("--host", default="127.0.0.1")
    s.add_argument("--port", type=int, default=8765)
    s.add_argument("--workers", type=int, default=None)
    s.add_argument("--no-open", action="store_true")
    s.add_argument("--allow-remote", action="store_true")
    s.set_defaults(func=cmd_serve)

    lib = sub.add_parser("library", help="manage the folders and film files Chiaro watches")
    lsub = lib.add_subparsers(dest="action", required=True)
    la = lsub.add_parser("add", help="watch folders or single film files")
    la.add_argument("path", nargs="+")
    ll = lsub.add_parser("list")
    ll.add_argument("--json", action="store_true")
    lr = lsub.add_parser("remove")
    lr.add_argument("id", type=int)
    lr.add_argument("--forget", action="store_true", help="also delete its films and their analyses")
    lib.set_defaults(func=cmd_library)

    sc = sub.add_parser("scan", help="scan libraries once and queue analyses")
    sc.add_argument("--json", action="store_true")
    sc.set_defaults(func=cmd_scan)

    an = sub.add_parser("analyze", help="run queued analyses in the foreground")
    an.add_argument("--tier", choices=("survey", "deep", "all"), default="all")
    an.add_argument("--workers", type=int, default=None)
    an.add_argument("--limit", type=int, default=None)
    an.set_defaults(func=cmd_analyze)

    st = sub.add_parser("status", help="collection and queue status")
    st.add_argument("--json", action="store_true")
    st.set_defaults(func=cmd_status)

    me = sub.add_parser("metrics", help="print metric definitions")
    me.add_argument("--json", action="store_true")
    me.set_defaults(func=cmd_metrics)

    do = sub.add_parser("doctor", help="check the installation")
    do.set_defaults(func=cmd_doctor)
    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.command is None:  # plain `chiaro`: start the dashboard
        args = parser.parse_args([*(sys.argv[1:] if argv is None else argv), "serve"])
    logging.basicConfig(
        level=logging.INFO if args.verbose else logging.WARNING, format="%(levelname)s %(name)s: %(message)s"
    )
    data_dir = resolve_data_dir(args.data_dir)
    try:
        return int(args.func(args, data_dir) or 0)
    except KeyboardInterrupt:
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

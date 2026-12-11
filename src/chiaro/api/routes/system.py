from __future__ import annotations

import os
import platform
import sqlite3
import subprocess
import sys
import time
from pathlib import Path

import platformdirs
from fastapi import APIRouter, Body, Depends, HTTPException, Request

from chiaro import __version__
from chiaro.analysis.metrics import as_list
from chiaro.color import vocabulary
from chiaro.media.probe import ffmpeg_version
from chiaro.settings import APP_NAME, Settings

from ..deps import data_dir, get_conn, runner
from . import folders

router = APIRouter(tags=["system"])


@router.get("/health")
def health(
    request: Request,
    conn: sqlite3.Connection = Depends(get_conn),
    d: Path = Depends(data_dir),
    r=Depends(runner),
):
    version = ffmpeg_version()
    films = conn.execute("SELECT COUNT(*) FROM films").fetchone()[0]
    s = Settings.load(conn)
    return {
        "version": __version__,
        "ffmpeg": {"found": version is not None, "version": version},
        "data_dir": str(d),
        "films": films,
        "workers": r.workers() if r else s.effective_workers,
        "folders": {
            "browse": bool(request.app.state.browse_folders),
            "dialog": bool(request.app.state.browse_folders) and folders.picker_command() is not None,
        },
    }


@router.get("/metrics")
def metrics():
    return as_list()


@router.get("/vocabulary")
def vocab():
    return [
        {"index": c.index, "name": c.name, "hex": c.hex, "band": c.band, "sector": c.sector, "level": c.level}
        for c in vocabulary.cells()
    ]


def _settings_json(s: Settings) -> dict:
    return {
        "workers": s.workers,
        "effective_workers": s.effective_workers,
        "deep_auto": s.deep_auto,
        "min_duration_s": s.min_duration_s,
        "paused": s.paused,
        "rescan_minutes": s.rescan_minutes,
        "match_online": s.match_online,
    }


@router.get("/settings")
def get_settings(conn: sqlite3.Connection = Depends(get_conn)):
    return _settings_json(Settings.load(conn))


@router.patch("/settings")
def patch_settings(
    changes: dict = Body(...), conn: sqlite3.Connection = Depends(get_conn), r=Depends(runner)
):
    changes = {k: v for k, v in changes.items() if k != "effective_workers"}
    s = Settings.load(conn)
    try:
        s.update(changes)
    except (ValueError, TypeError) as exc:
        raise HTTPException(400, str(exc)) from exc
    s.save(conn)
    if r:
        r.wake()
    return _settings_json(s)


# ---- where Chiaro keeps its data -------------------------------------------------------------

_SIZE_TTL_S = 20.0
_size_cache: dict[str, tuple[float, dict]] = {}


def dir_size(path: Path) -> int:
    """Total bytes of regular files under `path` (iterative os.scandir walk; symlinks not followed)."""
    total = 0
    stack = [str(path)]
    while stack:
        try:
            with os.scandir(stack.pop()) as it:
                for entry in it:
                    try:
                        if entry.is_dir(follow_symlinks=False):
                            stack.append(entry.path)
                        elif entry.is_file(follow_symlinks=False):
                            total += entry.stat(follow_symlinks=False).st_size
                    except OSError:
                        continue
        except OSError:
            continue
    return total


def _file_size(path: Path) -> int:
    try:
        return path.stat().st_size
    except OSError:
        return 0


def data_dir_source(d: Path) -> str:
    """How the data dir was chosen: "env" (CHIARO_DATA_DIR), "default", or "flag" (--data-dir)."""
    env = os.environ.get("CHIARO_DATA_DIR")
    if env and Path(env).expanduser().resolve() == d:
        return "env"
    if Path(platformdirs.user_data_dir(APP_NAME, appauthor=False)).resolve() == d:
        return "default"
    return "flag"


def file_manager_name() -> str:
    return {"darwin": "Finder", "win32": "File Explorer"}.get(sys.platform, "file manager")


def reveal_command(path: Path) -> list[str] | None:
    if sys.platform == "darwin":
        return ["open", str(path)]
    if sys.platform == "win32":
        return ["explorer", str(path)]
    import shutil

    return ["xdg-open", str(path)] if shutil.which("xdg-open") else None


def _storage_sizes(d: Path) -> dict:
    key = str(d)
    hit = _size_cache.get(key)
    if hit and time.monotonic() - hit[0] < _SIZE_TTL_S:
        return hit[1]
    db = sum(_file_size(d / n) for n in ("chiaro.db", "chiaro.db-wal", "chiaro.db-shm"))
    analyses = dir_size(d / "analyses")
    stills = dir_size(d / "stills")
    total = dir_size(d)
    sizes = {"database": db, "analyses": analyses, "stills": stills, "total": total}
    sizes["other"] = max(0, total - db - analyses - stills)
    _size_cache[key] = (time.monotonic(), sizes)
    return sizes


@router.get("/system/storage")
def storage(request: Request, conn: sqlite3.Connection = Depends(get_conn), d: Path = Depends(data_dir)):
    sizes = _storage_sizes(d)
    parts = [
        {
            "key": "database",
            "name": "Database",
            "path": "chiaro.db",
            "bytes": sizes["database"],
            "description": "Your library: film titles, folders, groups, your edits and settings, and the results of every analysis.",
            "recreatable": False,
        },
        {
            "key": "analyses",
            "name": "Analyses",
            "path": "analyses/",
            "bytes": sizes["analyses"],
            "description": "Measurements per film (colors, light, cutting). Safe to delete: Chiaro measures the films again.",
            "recreatable": True,
        },
        {
            "key": "stills",
            "name": "Stills",
            "path": "stills/",
            "bytes": sizes["stills"],
            "description": "Frames shown in the app and on share cards. Made again when needed.",
            "recreatable": True,
        },
    ]
    if sizes["other"]:
        parts.append(
            {
                "key": "other",
                "name": "Other",
                "path": "",
                "bytes": sizes["other"],
                "description": "Temporary and miscellaneous files.",
                "recreatable": False,
            }
        )
    libs = [
        {"path": r["path"], "kind": r["kind"]}
        for r in conn.execute("SELECT path, kind FROM libraries ORDER BY id")
    ]
    can_reveal = bool(request.app.state.browse_folders) and reveal_command(d) is not None
    return {
        "data_dir": str(d),
        "source": data_dir_source(d),
        "default_dir": str(Path(platformdirs.user_data_dir(APP_NAME, appauthor=False))),
        "total_bytes": sizes["total"],
        "parts": parts,
        "libraries": libs,
        "libraries_note": "Your films stay where they are. Chiaro only reads them: it never copies, moves or changes them.",
        "reveal": {"available": can_reveal, "label": file_manager_name()},
        "platform": platform.system(),
    }


@router.post("/system/storage/reveal")
def reveal_storage(request: Request, d: Path = Depends(data_dir)):
    """Show the data folder in the system file manager. Fixed path only; loopback servers only."""
    if not getattr(request.app.state, "browse_folders", True):
        raise HTTPException(403, "opening folders is off while Chiaro accepts remote connections")
    cmd = reveal_command(d)
    if cmd is None:
        raise HTTPException(501, "no file manager available on this system")
    try:
        subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except OSError as exc:
        raise HTTPException(500, f"could not open the folder: {exc}") from exc
    return {"opened": str(d)}

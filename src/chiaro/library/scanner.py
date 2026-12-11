"""Discover films in library folders and keep the catalog in step with the disk (FR-009…FR-020).

A scan never writes inside a library folder. It is incremental: files whose size and mtime are
unchanged are not re-read; renamed or moved files keep their identity through their fingerprint.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from pathlib import Path

from chiaro import db
from chiaro.catalog import metadata
from chiaro.media.probe import MediaError, MediaInfo, probe
from chiaro.settings import Settings

from . import naming, sidecar
from .fingerprint import fingerprint

GENERIC_FOLDERS = {"movies", "films", "film", "movie", "cinema", "video", "videos", "media", "watched",
                   "unwatched", "new", "downloads", "4k", "hd", "uhd", "1080p", "2160p", "library", "series"}  # fmt: skip


@dataclass
class ScanReport:
    libraries: int = 0
    files: int = 0
    added: int = 0
    changed: int = 0
    moved: int = 0
    missing: int = 0
    ignored: int = 0
    films: int = 0
    errors: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class Found:
    path: Path
    rel: tuple[str, ...]
    size: int
    mtime: float


def walk(root: Path) -> list[Found]:
    out: list[Found] = []
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames[:] = sorted(d for d in dirnames if not d.startswith("."))
        for name in sorted(filenames):
            if Path(name).suffix.lower() not in naming.VIDEO_EXTENSIONS:
                continue
            p = Path(dirpath) / name
            try:
                st = p.stat()
            except OSError:
                continue
            out.append(Found(p, p.relative_to(root).parts, st.st_size, st.st_mtime))
    return out


def _probe(path: Path) -> tuple[MediaInfo | None, str | None]:
    try:
        return probe(path), None
    except MediaError as exc:
        return None, str(exc)


_SCAN_LOCK = threading.Lock()  # the background runner and an add-and-review request may both scan


def scan(conn: sqlite3.Connection, settings: Settings, library_id: int | None = None) -> ScanReport:
    with _SCAN_LOCK:
        return _scan(conn, settings, library_id)


def _scan(conn: sqlite3.Connection, settings: Settings, library_id: int | None) -> ScanReport:
    report = ScanReport()
    libs = conn.execute(
        "SELECT * FROM libraries WHERE enabled = 1" + (" AND id = ?" if library_id else ""),
        (library_id,) if library_id else (),
    ).fetchall()
    for lib in libs:
        report.libraries += 1
        _scan_library(conn, settings, lib, report)
    with db.Tx(conn):
        metadata.cleanup(conn)
    report.films = conn.execute(
        "SELECT COUNT(DISTINCT film_id) FROM media_files WHERE present = 1 AND ignored_reason IS NULL"
    ).fetchone()[0]
    return report


def _scan_library(conn: sqlite3.Connection, settings: Settings, lib: sqlite3.Row, report: ScanReport) -> None:
    root = Path(lib["path"])
    single = lib["kind"] == "file"
    if not (root.is_file() if single else root.is_dir()):
        report.errors.append(f"not reachable: {root}")
        with db.Tx(conn):
            conn.execute("UPDATE media_files SET present = 0 WHERE library_id = ?", (lib["id"],))
        return
    found = [Found(root, (root.name,), root.stat().st_size, root.stat().st_mtime)] if single else walk(root)
    report.files += len(found)
    known_by_path = {r["path"]: r for r in conn.execute("SELECT * FROM media_files")}
    now = db.utcnow()

    # 1. Identify new or changed files (fingerprint + probe in parallel; probing dominates).
    todo = [f for f in found if not _unchanged(known_by_path.get(str(f.path)), f)]

    def inspect(f: Found):
        try:
            fp = fingerprint(f.path)
        except OSError as exc:
            return f, None, None, str(exc)
        info, err = _probe(f.path)
        return f, fp, info, err

    with ThreadPoolExecutor(8) as pool:
        inspected = list(pool.map(inspect, todo))

    seen_ids: set[int] = set()
    with db.Tx(conn):
        for f in found:
            row = known_by_path.get(str(f.path))
            if row is not None and _unchanged(row, f):
                seen_ids.add(row["id"])
                # Re-apply the ignore rules (they or the settings may have changed since the last scan).
                stored = json.loads(row["probe_json"]) if row["probe_json"] else None
                reason = (
                    None
                    if row["force_include"] == 1
                    else "excluded"
                    if row["force_include"] == -1
                    else _ignore(f, stored and stored.get("duration"), settings, single)
                )
                conn.execute(
                    "UPDATE media_files SET present = 1, last_seen_at = ?, ignored_reason = ? WHERE id = ?",
                    (now, reason, row["id"]),
                )
        for f, fp, info, err in inspected:
            if fp is None:
                report.errors.append(f"{f.path}: {err}")
                continue
            reason = _ignore(f, info.duration if info else None, settings, single)
            probe_json = json.dumps(info.to_dict()) if info else None
            by_fp = conn.execute("SELECT * FROM media_files WHERE fingerprint = ?", (fp,)).fetchone()
            by_path = known_by_path.get(str(f.path))
            if by_fp is not None:
                # Same content: unchanged-but-touched, or moved/renamed.
                if by_fp["path"] != str(f.path):
                    report.moved += 1
                    if by_path is not None and by_path["id"] != by_fp["id"]:
                        conn.execute("DELETE FROM media_files WHERE id = ?", (by_path["id"],))
                conn.execute(
                    """UPDATE media_files SET path = ?, library_id = ?, size = ?, mtime = ?, present = 1,
                       last_seen_at = ?, probe_json = COALESCE(?, probe_json),
                       ignored_reason = CASE force_include WHEN 1 THEN NULL WHEN -1 THEN 'excluded' ELSE ? END WHERE id = ?""",
                    (str(f.path), lib["id"], f.size, f.mtime, now, probe_json, reason, by_fp["id"]),
                )
                seen_ids.add(by_fp["id"])
            elif by_path is not None:
                # Same path, new content: the file was replaced; old results no longer apply.
                report.changed += 1
                conn.execute("DELETE FROM analyses WHERE media_id = ?", (by_path["id"],))
                conn.execute("DELETE FROM jobs WHERE media_id = ?", (by_path["id"],))
                conn.execute(
                    """UPDATE media_files SET fingerprint = ?, size = ?, mtime = ?, present = 1, last_seen_at = ?,
                       probe_json = ?, current_analysis_id = NULL,
                       ignored_reason = CASE force_include WHEN 1 THEN NULL WHEN -1 THEN 'excluded' ELSE ? END WHERE id = ?""",
                    (fp, f.size, f.mtime, now, probe_json, reason, by_path["id"]),
                )
                seen_ids.add(by_path["id"])
            else:
                report.added += 1
                cur = conn.execute(
                    """INSERT INTO media_files (library_id, fingerprint, path, size, mtime, present, ignored_reason,
                       probe_json, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)""",
                    (lib["id"], fp, str(f.path), f.size, f.mtime, reason, probe_json, now, now),
                )
                seen_ids.add(int(cur.lastrowid))
        # 2. Files of this library that were not seen are offline (results are kept).
        gone = conn.execute(
            f"SELECT id FROM media_files WHERE library_id = ? AND present = 1 AND id NOT IN ({','.join('?' * len(seen_ids)) or 'NULL'})",
            (lib["id"], *seen_ids),
        ).fetchall()
        report.missing += len(gone)
        conn.executemany("UPDATE media_files SET present = 0 WHERE id = ?", [(r["id"],) for r in gone])
        conn.execute("UPDATE libraries SET last_scan_at = ? WHERE id = ?", (now, lib["id"]))

        # 3. Films, metadata and inferred groups for everything present in this library.
        _assign_films(conn, root, lib["id"], single)
    report.ignored += conn.execute(
        "SELECT COUNT(*) FROM media_files WHERE library_id = ? AND present = 1 AND ignored_reason IS NOT NULL",
        (lib["id"],),
    ).fetchone()[0]


def _ignore(f: Found, duration: float | None, settings: Settings, single: bool) -> str | None:
    """Why a video is not counted as a film, or None. The length rule screens out extras in big
    folders; it never applies to a film added on its own or to an episode of a series."""
    reason = naming.ignore_reason(f.rel)
    if reason is None and duration is None:
        return "unreadable"
    if (
        reason is None
        and duration is not None
        and duration < settings.min_duration_s
        and not single
        and naming.parse_episode(f.path.stem) is None
    ):
        return "short"
    return reason


def _unchanged(row: sqlite3.Row | None, f: Found) -> bool:
    return row is not None and row["size"] == f.size and abs(row["mtime"] - f.mtime) < 1e-3


def _is_generic(folder_name: str) -> bool:
    cleaned = naming.franchise_name(folder_name)
    return (
        folder_name.startswith(("_", "."))
        or folder_name.casefold() in GENERIC_FOLDERS
        or cleaned.casefold() in GENERIC_FOLDERS
        or not naming.normalize(cleaned)
    )


def _assign_films(conn: sqlite3.Connection, root: Path, library_id: int, single: bool = False) -> None:
    rows = conn.execute(
        "SELECT * FROM media_files WHERE library_id = ? AND present = 1 AND ignored_reason IS NULL",
        (library_id,),
    ).fetchall()
    by_folder: dict[Path, list[sqlite3.Row]] = defaultdict(list)
    for r in rows:
        by_folder[Path(r["path"]).parent].append(r)

    def file_title(r) -> naming.ParsedName:
        return naming.parse_name(Path(r["path"]).stem)

    # A folder is a "film folder" when every video directly inside it parses to the same title
    # (and, for a file added on its own, when the folder name carries a year: "Downloads" is not a title).
    film_folder: dict[Path, bool] = {}
    for folder, items in by_folder.items():
        titles = {naming.normalize(file_title(r).title) for r in items}
        film_folder[folder] = (
            folder != root
            and len(titles) == 1
            and not any(naming.parse_episode(Path(r["path"]).stem) for r in items)
            and not (single and (_is_generic(folder.name) or not naming.parse_name(folder.name).year))
        )

    film_of_media: dict[int, int] = {}
    series: dict[int, str] = {}  # episode film → show name
    containers: dict[Path, set[int]] = defaultdict(set)
    touched: set[int] = set()
    for r in rows:
        path = Path(r["path"])
        folder = path.parent
        nfo = sidecar.find_and_parse(path)
        parsed_file = file_title(r)
        parsed_folder = naming.parse_name(folder.name) if film_folder.get(folder) else None
        # Best guess for title/year, folder names beat scene-style file names when they carry a year.
        if parsed_folder and parsed_folder.title and (parsed_folder.year or not parsed_file.year):
            guess, guess_src = parsed_folder, "folder"
        else:
            guess, guess_src = parsed_file, "filename"
        title = (nfo.title if nfo and nfo.title else None) or guess.title or path.stem
        year = (nfo.year if nfo and nfo.year else None) or guess.year or parsed_file.year
        ep = naming.parse_episode(path.stem)
        if ep and not (nfo and nfo.title):
            title, year, guess_src = ep.title, year if ep.year is None else ep.year, "filename"
            guess = naming.ParsedName(ep.title, ep.year)

        film_id = r["film_id"]
        if film_id is None:
            film_id = metadata.find_film(conn, title, year) or metadata.create_film(
                conn, title, year, guess_src
            )
            conn.execute("UPDATE media_files SET film_id = ? WHERE id = ?", (film_id, r["id"]))
        film_of_media[r["id"]] = film_id
        touched.add(film_id)
        if ep:
            conn.execute(
                "UPDATE films SET season = ?, episode = ? WHERE id = ?", (ep.season, ep.episode, film_id)
            )
            series[film_id] = ep.show
        metadata.apply(conn, film_id, {"title": guess.title, "year": guess.year}, guess_src)
        if nfo:
            metadata.apply(conn, film_id, {"title": nfo.title, "original_title": nfo.original_title,
                                           "year": nfo.year, "genres": nfo.genres}, "nfo")  # fmt: skip
            if nfo.directors:
                metadata.set_memberships(conn, film_id, "director", nfo.directors, "nfo")
            if nfo.collection:
                metadata.set_memberships(conn, film_id, "franchise", [nfo.collection], "nfo")
        container = folder.parent if film_folder.get(folder) else folder
        if container != root and root in container.parents:
            containers[container].add(film_id)

    # Folder franchises: a non-generic folder holding two or more films.
    folder_franchise: dict[int, str] = {}
    for container, films in containers.items():
        if len(films) >= 2 and not _is_generic(container.name):
            for fid in films:
                folder_franchise[fid] = naming.franchise_name(container.name)
    # Episodes of one show form a group wherever their files are.
    folder_franchise.update(series)
    for fid in touched:
        if fid in folder_franchise:
            metadata.set_memberships(conn, fid, "franchise", [folder_franchise[fid]], "folder")
        else:
            # Drop folder-inferred franchise if the folder no longer qualifies (NFO/user stay).
            metadata.set_memberships(conn, fid, "franchise", [], "folder")
        metadata.refresh_primary_media(conn, fid)

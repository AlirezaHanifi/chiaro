"""Where Chiaro keeps its state, and the owner-adjustable knobs stored in the database."""

from __future__ import annotations

import json
import os
import sqlite3
from dataclasses import asdict, dataclass, fields
from pathlib import Path

import platformdirs

APP_NAME = "Chiaro"


def resolve_data_dir(explicit: str | os.PathLike | None = None) -> Path:
    """Data directory: explicit argument > CHIARO_DATA_DIR > platform user-data dir."""
    raw = explicit or os.environ.get("CHIARO_DATA_DIR")
    path = Path(raw).expanduser() if raw else Path(platformdirs.user_data_dir(APP_NAME, appauthor=False))
    path = path.resolve()
    path.mkdir(parents=True, exist_ok=True)
    return path


def default_workers() -> int:
    # FFmpeg decoding is itself multithreaded; one analysis per ~4 cores keeps the machine usable.
    return max(1, (os.cpu_count() or 4) // 4)


@dataclass
class Settings:
    """Owner-editable settings (persisted in the `settings` table)."""

    workers: int = 0  # 0 = automatic (default_workers())
    deep_auto: bool = True  # run the deep tier automatically once survey work is done
    min_duration_s: float = 40 * 60  # files shorter than this are ignored as non-films
    paused: bool = False
    rescan_minutes: float = 15.0
    match_online: bool = False  # after each scan, match new films to Wikidata (sends titles only)

    @property
    def effective_workers(self) -> int:
        return self.workers if self.workers > 0 else default_workers()

    @classmethod
    def load(cls, conn: sqlite3.Connection) -> Settings:
        values = {
            row["key"]: json.loads(row["value"]) for row in conn.execute("SELECT key, value FROM settings")
        }
        known = {f.name for f in fields(cls)}
        return cls(**{k: v for k, v in values.items() if k in known})

    def save(self, conn: sqlite3.Connection) -> None:
        with conn:
            for key, value in asdict(self).items():
                conn.execute(
                    "INSERT INTO settings(key, value) VALUES (?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (key, json.dumps(value)),
                )

    def update(self, changes: dict) -> Settings:
        known = {f.name: f.type for f in fields(self)}
        for key, value in changes.items():
            if key not in known:
                raise ValueError(f"unknown setting: {key}")
            if key == "workers" and not (0 <= int(value) <= 64):
                raise ValueError("workers must be between 0 (auto) and 64")
            if key == "min_duration_s" and not (0 <= float(value) <= 6 * 3600):
                raise ValueError("min_duration_s must be between 0 and 21600")
            if key == "rescan_minutes" and not (1 <= float(value) <= 24 * 60):
                raise ValueError("rescan_minutes must be between 1 and 1440")
            setattr(self, key, value)
        return self

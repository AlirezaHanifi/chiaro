"""Analyze one media file at one tier and record the results (research.md R1, R7).

Artifacts go to ``<data>/analyses/<fingerprint>/<tier>-v<version>/`` and stills to
``<data>/stills/<fingerprint>/``; the catalog gets one `analyses` row plus `measurements` rows. A
re-run of the same (media, tier, version) replaces the previous result, so analysis is idempotent.
"""

from __future__ import annotations

import json
import shutil
import sqlite3
import time
from collections import deque
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from chiaro import db
from chiaro.media import bars, decode, stills
from chiaro.media.frames import FrameStream, SamplingPlan
from chiaro.media.probe import MediaInfo, probe

from . import cuts, exclusions, measure, moods, profile, series
from .metrics import SAMPLE_METRICS

# Bump a tier's version when its measurements change meaning; old results are then re-analyzed.
VERSIONS = {"survey": 1, "deep": 1}
TIER_RANK = {"survey": 1, "deep": 2}

Progress = Callable[[float], None]
CARD_STRIP_BINS = 48
LOOKS_FILE = "looks.json"  # moods and still palettes, next to samples.npz
MEASURE_THREADS = 2
MAX_IN_FLIGHT = 4


@dataclass(frozen=True)
class TierPlan:
    mode: str
    width: int
    fps: float = 4.0
    min_gap: float = 2.0
    reference_only: bool = False  # skip non-reference frames while decoding (research.md R12)
    hardware: bool = False  # allow hardware decoding (media/decode.py)


TIERS = {
    "survey": TierPlan(mode="keyframes", width=256, min_gap=2.0),
    "deep": TierPlan(mode="fps", width=192, fps=4.0, reference_only=True, hardware=True),
}


def artifact_dir(data_dir: Path, fingerprint: str, tier: str) -> Path:
    return data_dir / "analyses" / fingerprint / f"{tier}-v{VERSIONS[tier]}"


def stills_dir(data_dir: Path, fingerprint: str) -> Path:
    return data_dir / "stills" / fingerprint


def _load_info(conn: sqlite3.Connection, media: sqlite3.Row) -> MediaInfo:
    if media["probe_json"]:
        return MediaInfo.from_dict(json.loads(media["probe_json"]))
    info = probe(media["path"])
    conn.execute(
        "UPDATE media_files SET probe_json = ? WHERE id = ?", (json.dumps(info.to_dict()), media["id"])
    )
    return info


def _known_crop(conn: sqlite3.Connection, media_id: int) -> tuple[bool, bars.Crop | None]:
    row = conn.execute(
        "SELECT crop FROM analyses WHERE media_id = ? AND status = 'done' ORDER BY id DESC LIMIT 1",
        (media_id,),
    ).fetchone()
    if row is None:
        return False, None
    if row["crop"] in (None, "null"):
        return True, None
    return True, bars.Crop(**json.loads(row["crop"]))


def run(data_dir: Path, media_id: int, tier: str, progress: Progress | None = None) -> int:
    """Analyze and record; returns the analysis id. Raises on failure (after recording it)."""
    conn = db.connect(data_dir)
    started = db.utcnow()
    t0 = time.monotonic()
    media = conn.execute("SELECT * FROM media_files WHERE id = ?", (media_id,)).fetchone()
    if media is None:
        raise LookupError(f"media {media_id} not found")
    try:
        result = _analyze(data_dir, conn, media, tier, progress or (lambda _p: None))
    except Exception as exc:
        _record_failure(conn, media_id, tier, started, time.monotonic() - t0, exc)
        conn.close()
        raise
    analysis_id = _record(conn, media, tier, started, time.monotonic() - t0, result)
    conn.close()
    prune_stale_artifacts(data_dir, media["fingerprint"])
    return analysis_id


def prune_stale_artifacts(data_dir: Path, fingerprint: str) -> None:
    """Drop result folders of older analysis versions once a film has a current one: only the
    current version is ever read, and the old ones would otherwise pile up after every bump."""
    root = data_dir / "analyses" / fingerprint
    if not root.is_dir():
        return
    keep = {artifact_dir(data_dir, fingerprint, tier).name for tier in VERSIONS}
    for child in root.iterdir():
        if child.is_dir() and child.name not in keep and not child.name.endswith(".tmp"):
            shutil.rmtree(child, ignore_errors=True)


def _analyze(
    data_dir: Path, conn: sqlite3.Connection, media: sqlite3.Row, tier: str, progress: Progress
) -> dict:
    path = media["path"]
    info = _load_info(conn, media)
    known, crop = _known_crop(conn, media["id"])
    if not known:
        crop = bars.detect_crop(path, info)
    progress(0.02)
    tp = TIERS[tier]
    plan = SamplingPlan(
        mode=tp.mode,
        width=tp.width,
        fps=tp.fps,
        min_gap=tp.min_gap,
        reference_only=tp.reference_only,
        hwaccel=decode.choose_hwaccel(info) if tp.hardware else None,
    )
    stream = FrameStream(path, info, plan, crop=crop, batch=48 if tier == "survey" else 64)
    acc = measure.Measurements()
    sprite = stills.SpriteCollector(info.duration) if tier == "survey" else None
    seen = 0
    # Measuring overlaps decoding: NumPy releases the GIL, so two threads keep up with a fast decoder.
    # At most MAX_IN_FLIGHT batches wait, which bounds memory.
    pending: deque[tuple[np.ndarray, Future]] = deque()

    def collect(block_until: int) -> None:
        while len(pending) > block_until:
            t_done, fut = pending.popleft()
            acc.add(t_done, fut.result())
            progress(min(0.95, 0.02 + 0.9 * (float(t_done[-1]) / info.duration)))

    with ThreadPoolExecutor(MEASURE_THREADS) as pool:
        for batch in stream:
            n = len(batch)
            t = stream.timestamps(seen + n)[seen:]
            pending.append((t, pool.submit(measure.measure_batch, batch)))
            if sprite is not None:
                sprite.offer(t, batch)
            seen += n
            collect(MAX_IN_FLIGHT)
        collect(0)
    s = acc.stack()
    ex = exclusions.compute(
        s["t"], s["black"], s["aux"][:, 1], s["metrics"][:, SAMPLE_METRICS.index("shadows")], info.duration
    )
    prof = profile.build(s, ex, info.duration)
    extra_values: dict[str, dict] = {}
    cut_times = None
    if tier == "deep":
        cut_times = cuts.detect(s["t"], s["hist"], s["grid"], ex.keep)
        picture_s = float(ex.keep.mean()) * info.duration
        extra_values = {k: {"value": v} for k, v in cuts.cut_metrics(cut_times, picture_s).items()}
    flags = list(prof.flags)
    if info.hdr:
        flags.append("hdr_tonemapped")
    if crop is not None:
        flags.append("letterboxed" if crop.h < bars.oriented_size(info)[1] else "pillarboxed")
    if tier == "survey" and len(s["t"]) < 0.15 * info.duration / tp.min_gap:
        flags.append("sparse_keyframes")

    out = artifact_dir(data_dir, media["fingerprint"], tier)
    tmp = out.with_name(out.name + ".tmp")
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    np.savez_compressed(
        tmp / "samples.npz",
        t=s["t"].astype(np.float32),
        metrics=s["metrics"],
        aux=s["aux"],
        hist=s["hist"].astype(np.float16),
        hue=s["hue"].astype(np.float16),
        grid=s["grid"].astype(np.float16),
        keep=ex.keep,
        black=ex.black,
        cuts=np.asarray(cut_times if cut_times is not None else [], dtype=np.float32),
    )
    np.savez_compressed(tmp / "series.npz", **prof.series)
    sd = stills_dir(data_dir, media["fingerprint"])
    reuse_stills = tier != "survey" and (sd / "stills.json").exists()
    still_times = (
        [x["t"] for x in json.loads((sd / "stills.json").read_text())]
        if reuse_stills
        else stills.choose_still_times(s["t"], s["hist"], ex.keep)
    )
    (tmp / LOOKS_FILE).write_text(
        json.dumps(
            {
                "moods": moods.build(prof.series, prof.cell_lab, info.duration),
                "still_palettes": profile.still_palettes(
                    s["t"], s["hist"], ex.keep, prof.cell_lab, still_times, info.duration
                ),
            },
            separators=(",", ":"),
        )
    )
    shutil.rmtree(out, ignore_errors=True)
    tmp.rename(out)

    still_list = None
    if not reuse_stills:
        still_list = stills.write_stills(sd, path, info, crop, still_times)
        if sprite is not None:
            sprite.write(sd)
    progress(1.0)
    summary = {
        "palette": prof.palette,
        "hue": [round(float(v), 4) for v in prof.hue],
        "exclusions": ex.summary(info.duration),
        "duration": round(info.duration, 2),
        "samples": len(s["t"]),
        "hdr": info.hdr,
        "resolution": [info.width, info.height],
        "decoder": stream.decoder,
        "cuts": None if cut_times is None else [round(float(c), 2) for c in cut_times],
        "strip": series.dominant_colors(prof.series, CARD_STRIP_BINS),
    }
    if still_list is None and (sd / "stills.json").exists():
        still_list = json.loads((sd / "stills.json").read_text())
    summary["stills"] = len(still_list or [])
    return {
        "values": {**prof.values, **extra_values},
        "summary": summary,
        "flags": flags,
        "crop": crop,
        "samples": len(s["t"]),
        "excluded": ex.summary(info.duration),
        "hist": prof.hist,
        "cell_lab": prof.cell_lab,
        "arc": prof.arc,
        "artifact_dir": str(out.relative_to(data_dir)),
    }


def _record(
    conn: sqlite3.Connection, media: sqlite3.Row, tier: str, started: str, elapsed: float, r: dict
) -> int:
    version = VERSIONS[tier]
    with db.Tx(conn):
        conn.execute(
            "DELETE FROM analyses WHERE media_id = ? AND tier = ? AND version = ?",
            (media["id"], tier, version),
        )
        cur = conn.execute(
            """INSERT INTO analyses (media_id, tier, version, status, started_at, finished_at, elapsed_s, samples,
                   crop, flags, excluded, summary_json, hist, cell_lab, arc, artifact_dir)
               VALUES (?, ?, ?, 'done', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                media["id"], tier, version, started, db.utcnow(), round(elapsed, 2), r["samples"],
                json.dumps(r["crop"].to_dict() if r["crop"] else None), json.dumps(r["flags"]),
                json.dumps(r["excluded"]), json.dumps(r["summary"], separators=(",", ":")),
                r["hist"].astype(np.float32).tobytes(), r["cell_lab"].astype(np.float32).tobytes(),
                r["arc"].astype(np.float32).tobytes(), r["artifact_dir"],
            ),
        )  # fmt: skip
        analysis_id = int(cur.lastrowid)
        conn.executemany(
            "INSERT INTO measurements (analysis_id, metric, value, p10, p50, p90) VALUES (?, ?, ?, ?, ?, ?)",
            [
                (analysis_id, k, v.get("value"), v.get("p10"), v.get("p50"), v.get("p90"))
                for k, v in r["values"].items()
            ],
        )
        _refresh_current(conn, media["id"])
    return analysis_id


def _refresh_current(conn: sqlite3.Connection, media_id: int) -> None:
    """Current analysis = the deepest tier done at its current version (deep supersedes survey)."""
    rows = conn.execute(
        "SELECT id, tier, version FROM analyses WHERE media_id = ? AND status = 'done'", (media_id,)
    ).fetchall()
    valid = [r for r in rows if VERSIONS.get(r["tier"]) == r["version"]]
    best = max(valid, key=lambda r: (TIER_RANK[r["tier"]], r["id"]), default=None)
    conn.execute(
        "UPDATE media_files SET current_analysis_id = ? WHERE id = ?",
        (best["id"] if best else None, media_id),
    )


def _record_failure(
    conn: sqlite3.Connection, media_id: int, tier: str, started: str, elapsed: float, exc: Exception
) -> None:
    version = VERSIONS[tier]
    message = f"{type(exc).__name__}: {exc}"[:800]
    with db.Tx(conn):
        existing = conn.execute(
            "SELECT id, status FROM analyses WHERE media_id = ? AND tier = ? AND version = ?",
            (media_id, tier, version),
        ).fetchone()
        if existing and existing["status"] == "done":
            return  # keep the good result from an earlier run
        conn.execute(
            "DELETE FROM analyses WHERE media_id = ? AND tier = ? AND version = ?", (media_id, tier, version)
        )
        conn.execute(
            """INSERT INTO analyses (media_id, tier, version, status, started_at, finished_at, elapsed_s, error)
               VALUES (?, ?, ?, 'failed', ?, ?, ?, ?)""",
            (media_id, tier, version, started, db.utcnow(), round(elapsed, 2), message),
        )


def load_series(data_dir: Path, artifact: str) -> dict[str, np.ndarray]:
    with np.load(data_dir / artifact / "series.npz") as z:
        return {k: z[k] for k in z.files}


def load_looks(data_dir: Path, artifact: str) -> dict:
    """Moods and per-still palettes of an analysis ({} when the artifact has none)."""
    try:
        return json.loads((data_dir / artifact / LOOKS_FILE).read_text())
    except (FileNotFoundError, ValueError):
        return {}

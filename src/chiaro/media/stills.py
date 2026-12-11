"""Representative stills and the hover sprite.

Stills are grabbed at full quality with one FFmpeg seek each. The sprite (10×10 tiles, 160 px wide)
is assembled from frames already decoded during survey analysis, so it costs no extra decoding.
"""

from __future__ import annotations

import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from itertools import pairwise
from pathlib import Path

import numpy as np
from PIL import Image

from chiaro.color import oklab

from . import hdr
from .bars import Crop
from .frames import frame_size
from .probe import MediaInfo, binary

STILL_WIDTH = 960
SPRITE_TILES = 100
SPRITE_COLS = 10
SPRITE_WIDTH = 160


def grab(
    path: str, info: MediaInfo, crop: Crop | None, t: float, width: int = STILL_WIDTH
) -> np.ndarray | None:
    """One decoded frame at time t as uint8 sRGB (H, W, 3); HDR is tone mapped."""
    w, h = frame_size(info, crop, width)
    is_hdr = info.hdr is not None
    chain = [crop.filter()] if crop else []
    in_range = "pc" if info.color_range == "pc" else "tv"
    chain += [
        f"scale={w}:{h}:flags=lanczos:in_color_matrix={info.matrix}:in_range={in_range}:out_range=pc",
        "format=rgb48le" if is_hdr else "format=rgb24",
    ]
    cmd = [binary("ffmpeg"), "-v", "error", "-nostdin", "-ss", f"{max(0.0, t):.3f}", "-i", path,
           "-frames:v", "1", "-an", "-sn", "-vf", ",".join(chain), "-f", "rawvideo", "-"]  # fmt: skip
    out = subprocess.run(cmd, capture_output=True, check=False).stdout
    bpp = 6 if is_hdr else 3
    if len(out) < w * h * bpp:
        return None
    if is_hdr:
        raw = np.frombuffer(out[: w * h * 6], np.uint16).reshape(h, w, 3)
        lin = hdr.tonemap(raw, info.hdr or "pq")
        return np.clip(np.round(oklab.linear_to_srgb(lin) * 255), 0, 255).astype(np.uint8)
    return np.frombuffer(out[: w * h * 3], np.uint8).reshape(h, w, 3)


def choose_still_times(t: np.ndarray, hist: np.ndarray, keep: np.ndarray, count: int = 12) -> list[float]:
    """In each of `count` equal runtime segments, the kept sample most typical of that segment.

    "Typical" = closest (L1 over the vocabulary histogram) to the segment's mean histogram, which
    favors frames that look like the stretch they stand for rather than outliers.
    """
    if len(t) == 0:
        return []
    kept = np.flatnonzero(keep)
    if len(kept) == 0:
        kept = np.arange(len(t))
    edges = np.linspace(t[kept[0]], t[kept[-1]] + 1e-6, count + 1)
    times = []
    for a, b in pairwise(edges):
        seg = kept[(t[kept] >= a) & (t[kept] < b)]
        if len(seg) == 0:
            continue
        mean = hist[seg].mean(axis=0)
        dist = np.abs(hist[seg] - mean).sum(axis=1)
        times.append(float(t[seg[int(np.argmin(dist))]]))
    return times


def write_stills(
    out_dir: Path, path: str, info: MediaInfo, crop: Crop | None, times: list[float], workers: int = 4
) -> list[dict]:
    out_dir.mkdir(parents=True, exist_ok=True)

    def one(item):
        i, t = item
        img = grab(path, info, crop, t)
        if img is None:
            return None
        name = f"still-{i:02d}.jpg"
        Image.fromarray(img).save(out_dir / name, quality=86, optimize=True)
        return {"file": name, "t": round(t, 3)}

    with ThreadPoolExecutor(workers) as pool:
        stills = [s for s in pool.map(one, enumerate(times)) if s]
    (out_dir / "stills.json").write_text(json.dumps(stills))
    return stills


class SpriteCollector:
    """Keeps the decoded frame nearest to each of 100 evenly spaced times during streaming."""

    def __init__(self, duration: float, tiles: int = SPRITE_TILES):
        self.targets = (np.arange(tiles) + 0.5) / tiles * duration
        self.best_dt = np.full(tiles, np.inf)
        self.frames: list[np.ndarray | None] = [None] * tiles
        self.times = np.zeros(tiles)

    def offer(self, t: np.ndarray, frames: np.ndarray) -> None:
        if len(t) == 0:
            return
        for k, target in enumerate(self.targets):
            i = int(np.argmin(np.abs(t - target)))
            dt = abs(float(t[i]) - target)
            if dt < self.best_dt[k]:
                self.best_dt[k] = dt
                self.times[k] = float(t[i])
                self.frames[k] = _thumb(frames[i])

    def write(self, out_dir: Path) -> dict | None:
        tiles = [f for f in self.frames if f is not None]
        if not tiles:
            return None
        tw, th = tiles[0].size
        rows = int(np.ceil(len(self.frames) / SPRITE_COLS))
        sheet = Image.new("RGB", (tw * SPRITE_COLS, th * rows))
        for k, f in enumerate(self.frames):
            if f is not None:
                sheet.paste(f.resize((tw, th)), ((k % SPRITE_COLS) * tw, (k // SPRITE_COLS) * th))
        out_dir.mkdir(parents=True, exist_ok=True)
        sheet.save(out_dir / "sprite.jpg", quality=78, optimize=True)
        meta = {"file": "sprite.jpg", "cols": SPRITE_COLS, "rows": rows, "tile_w": tw, "tile_h": th,
                "times": [round(float(x), 2) for x in self.times]}  # fmt: skip
        (out_dir / "sprite.json").write_text(json.dumps(meta))
        return meta


def _thumb(frame: np.ndarray) -> Image.Image:
    if frame.dtype != np.uint8:
        frame = np.clip(np.round(oklab.linear_to_srgb(frame) * 255), 0, 255).astype(np.uint8)
    img = Image.fromarray(frame)
    h = max(1, round(SPRITE_WIDTH * img.height / img.width))
    return img.resize((SPRITE_WIDTH, h), Image.Resampling.BILINEAR)

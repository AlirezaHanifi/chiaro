"""Letterbox / pillarbox detection from a handful of spread-out keyframes.

A row (column) counts as picture when its mean brightness is clearly above black in a good share of
non-dark frames. Using the row *mean* keeps burned-in subtitles, which sit in the bars but cover only
a small part of the row, from being taken for picture.
"""

from __future__ import annotations

import subprocess
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass

import numpy as np

from .probe import MediaInfo, binary

PROBE_WIDTH = 320
ACTIVE_LEVEL = 28  # mean luma (0–255, full range) separating picture from bars
MIN_ACTIVE_SHARE = 0.25  # share of non-dark frames in which a line must be active
MIN_BAR = 0.01  # bars thinner than this share of the frame are ignored


@dataclass(frozen=True)
class Crop:
    x: int
    y: int
    w: int
    h: int

    def filter(self) -> str:
        return f"crop={self.w}:{self.h}:{self.x}:{self.y}"

    def to_dict(self) -> dict:
        return asdict(self)


def oriented_size(info: MediaInfo) -> tuple[int, int]:
    """Frame size after FFmpeg's automatic rotation."""
    return (info.height, info.width) if info.rotation in (90, 270) else (info.width, info.height)


def _grab_gray(path: str, t: float, w: int, h: int, info: MediaInfo) -> np.ndarray | None:
    cmd = [
        binary("ffmpeg"), "-v", "error", "-nostdin", "-skip_frame", "nokey", "-ss", f"{t:.3f}", "-i", path,
        "-frames:v", "1", "-an", "-sn",
        "-vf", f"scale={w}:{h}:flags=area:in_range={'pc' if info.color_range == 'pc' else 'tv'}:out_range=pc,"
               "format=gray",
        "-f", "rawvideo", "-",
    ]  # fmt: skip
    out = subprocess.run(cmd, capture_output=True, check=False).stdout
    if len(out) < w * h:
        return None
    return np.frombuffer(out[: w * h], np.uint8).reshape(h, w)


def _content_span(active_share: np.ndarray) -> tuple[int, int]:
    on = np.flatnonzero(active_share >= MIN_ACTIVE_SHARE)
    if len(on) == 0:
        return 0, len(active_share)
    return int(on[0]), int(on[-1]) + 1


def detect_crop(path: str, info: MediaInfo, samples: int = 24, workers: int = 6) -> Crop | None:
    """Return the picture area in source pixels, or None when there are no bars."""
    src_w, src_h = oriented_size(info)
    w = PROBE_WIDTH
    h = max(16, round(w * src_h / src_w / 2) * 2)
    times = np.linspace(0.06, 0.94, samples) * info.duration
    with ThreadPoolExecutor(workers) as pool:
        frames = [f for f in pool.map(lambda t: _grab_gray(path, t, w, h, info), times) if f is not None]
    frames = [f for f in frames if f.mean() > ACTIVE_LEVEL * 0.6]  # skip fades and night shots
    if len(frames) < 3:
        return None
    stack = np.stack(frames).astype(np.float32)
    rows = (stack.mean(axis=2) > ACTIVE_LEVEL).mean(axis=0)
    cols = (stack.mean(axis=1) > ACTIVE_LEVEL).mean(axis=0)
    top, bottom = _content_span(rows)
    left, right = _content_span(cols)
    if top < MIN_BAR * h and h - bottom < MIN_BAR * h:
        top, bottom = 0, h
    if left < MIN_BAR * w and w - right < MIN_BAR * w:
        left, right = 0, w
    if (top, bottom, left, right) == (0, h, 0, w):
        return None
    sx, sy = src_w / w, src_h / h
    # Shrink by one probe pixel on each cut side to stay clear of soft bar edges.
    y0 = int(np.ceil((top + (1 if top else 0)) * sy))
    y1 = int(np.floor((bottom - (1 if bottom < h else 0)) * sy))
    x0 = int(np.ceil((left + (1 if left else 0)) * sx))
    x1 = int(np.floor((right - (1 if right < w else 0)) * sx))
    x0, y0 = x0 + x0 % 2, y0 + y0 % 2
    cw, ch = (x1 - x0) // 2 * 2, (y1 - y0) // 2 * 2
    if cw < src_w * 0.3 or ch < src_h * 0.3:
        return None  # implausible; better to measure the full frame than a wrong crop
    return Crop(x0, y0, cw, ch)

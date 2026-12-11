"""Synthetic films with known ground truth, generated with FFmpeg's lavfi sources (Constitution VI).

A film is a list of solid-color shots (each one shot = one cut boundary), optional letterbox bars,
optional end credits (black with small white text blocks) and an optional NFO sidecar.
"""

from __future__ import annotations

import subprocess
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from chiaro.color import oklab


@dataclass
class Shot:
    color: str  # "#rrggbb"
    seconds: float


@dataclass
class SynthFilm:
    shots: list[Shot]
    width: int = 320
    height: int = 180  # picture area (before bars)
    bars: int = 0  # letterbox bar height in pixels, top and bottom
    credits_s: float = 0.0
    fps: int = 24
    gop: int = 24  # keyframe interval in frames
    nfo: dict | None = None
    extra_args: list[str] = field(default_factory=list)

    @property
    def duration(self) -> float:
        return sum(s.seconds for s in self.shots) + self.credits_s

    @property
    def cut_times(self) -> list[float]:
        t = np.cumsum([s.seconds for s in self.shots])
        cuts = list(t[:-1])
        if self.credits_s:
            cuts.append(float(t[-1]))
        return [float(c) for c in cuts]

    def expected_lab(self) -> np.ndarray:
        """Duration-weighted mean OKLab of the picture, excluding credits."""
        labs = np.array(
            [oklab.srgb8_to_oklab(np.array([_rgb(s.color)]))[0] for s in self.shots], dtype=np.float64
        )
        w = np.array([s.seconds for s in self.shots])
        return (labs * w[:, None]).sum(axis=0) / w.sum()


def _rgb(hex_color: str) -> tuple[int, int, int]:
    h = hex_color.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def make(path: Path, film: SynthFilm) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    w, h = film.width, film.height
    full_h = h + 2 * film.bars
    inputs: list[str] = []
    chains: list[str] = []
    labels: list[str] = []
    for i, shot in enumerate(film.shots):
        inputs += [
            "-f",
            "lavfi",
            "-i",
            f"color=c=0x{shot.color.lstrip('#')}:s={w}x{h}:r={film.fps}:d={shot.seconds}",
        ]
        chain = f"[{i}:v]format=yuv420p"
        if film.bars:
            chain += f",pad={w}:{full_h}:0:{film.bars}:black"
        chains.append(chain + f"[v{i}]")
        labels.append(f"[v{i}]")
    if film.credits_s:
        i = len(film.shots)
        inputs += ["-f", "lavfi", "-i", f"color=c=black:s={w}x{full_h}:r={film.fps}:d={film.credits_s}"]
        # ~9% of the frame in white "text lines", like a credits roll.
        lines = 12
        boxes = ",".join(
            f"drawbox=x={w // 2 - w // 5}:y={int(full_h * 0.12) + k * int(full_h * 0.064)}:w={2 * w // 5 - 8 * (k % 3)}"
            f":h={max(3, full_h // 56)}:color=white:t=fill"
            for k in range(lines)
        )
        chains.append(f"[{i}:v]format=yuv420p,{boxes}[v{i}]")
        labels.append(f"[v{i}]")
    graph = ";".join(chains) + ";" + "".join(labels) + f"concat=n={len(labels)}:v=1:a=0[out]"
    cmd = ["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", graph, "-map", "[out]",
           "-c:v", "libx264", "-preset", "ultrafast", "-crf", "12", "-g", str(film.gop), "-keyint_min", str(film.gop),
           "-sc_threshold", "0", "-pix_fmt", "yuv420p", "-color_range", "tv", "-colorspace", "bt709",
           "-color_primaries", "bt709", "-color_trc", "bt709", *film.extra_args, str(path)]  # fmt: skip
    subprocess.run(cmd, check=True)
    if film.nfo is not None:
        write_nfo(path.with_suffix(".nfo"), **film.nfo)
    return path


def write_nfo(path: Path, title: str, year: int | None = None, directors: list[str] | None = None,
              collection: str | None = None, genres: list[str] | None = None) -> None:  # fmt: skip
    parts = [f"<title>{title}</title>"]
    if year:
        parts.append(f"<year>{year}</year>")
    parts += [f"<director>{d}</director>" for d in directors or []]
    parts += [f"<genre>{g}</genre>" for g in genres or []]
    if collection:
        parts.append(f"<set><name>{collection}</name></set>")
    path.write_text('<?xml version="1.0" encoding="UTF-8"?>\n<movie>' + "".join(parts) + "</movie>\n")

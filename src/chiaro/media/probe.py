"""Locate FFmpeg and describe a media file with ffprobe."""

from __future__ import annotations

import json
import shutil
import subprocess
from dataclasses import asdict, dataclass
from functools import cache
from pathlib import Path


class MediaError(RuntimeError):
    """A file could not be probed or decoded."""


@cache
def binary(name: str) -> str:
    found = shutil.which(name)
    if not found:
        raise MediaError(f"{name} not found on PATH. Install FFmpeg (e.g. `brew install ffmpeg`).")
    return found


def ffmpeg_version() -> str | None:
    try:
        out = subprocess.run(
            [binary("ffmpeg"), "-version"], capture_output=True, text=True, check=True
        ).stdout
    except (MediaError, subprocess.CalledProcessError):
        return None
    return out.split("\n", 1)[0].removeprefix("ffmpeg version ").split(" ")[0]


HDR_TRANSFERS = {"smpte2084": "pq", "arib-std-b67": "hlg"}


@dataclass
class MediaInfo:
    duration: float
    width: int
    height: int
    sar: float  # sample (pixel) aspect ratio
    fps: float
    codec: str
    pix_fmt: str
    color_space: str
    color_transfer: str
    color_primaries: str
    color_range: str
    rotation: int
    bit_depth: int
    title: str | None = None

    @property
    def hdr(self) -> str | None:
        return HDR_TRANSFERS.get(self.color_transfer)

    @property
    def matrix(self) -> str:
        """YUV→RGB matrix name for FFmpeg's scale filter."""
        if self.color_space in ("bt2020nc", "bt2020c", "bt2020_ncl"):
            return "bt2020"
        if self.color_space in ("bt470bg", "smpte170m", "bt601") or (
            self.color_space in ("", "unknown") and self.height <= 576
        ):
            return "bt601"
        return "bt709"

    def to_dict(self) -> dict:
        d = asdict(self)
        d["hdr"] = self.hdr
        return d

    @classmethod
    def from_dict(cls, d: dict) -> MediaInfo:
        return cls(**{k: v for k, v in d.items() if k in cls.__dataclass_fields__})


def _ratio(text: str | None, default: float = 0.0) -> float:
    if not text or text in ("0/0", "N/A"):
        return default
    if ":" in text or "/" in text:
        a, b = text.replace(":", "/").split("/")
        return float(a) / float(b) if float(b) else default
    return float(text)


def probe(path: Path | str) -> MediaInfo:
    cmd = [
        binary("ffprobe"), "-v", "error", "-select_streams", "v:0", "-print_format", "json",
        "-show_entries",
        "stream=codec_name,width,height,pix_fmt,sample_aspect_ratio,avg_frame_rate,r_frame_rate,duration,"
        "color_space,color_transfer,color_primaries,color_range,bits_per_raw_sample:stream_side_data=rotation"
        ":stream_tags=rotate:format=duration:format_tags=title",
        str(path),
    ]  # fmt: skip
    res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if res.returncode != 0:
        raise MediaError(f"ffprobe failed: {res.stderr.strip()[:300]}")
    data = json.loads(res.stdout or "{}")
    streams = data.get("streams") or []
    if not streams:
        raise MediaError("no video stream")
    s, fmt = streams[0], data.get("format", {})
    duration = _ratio(str(fmt.get("duration") or s.get("duration") or 0))
    if duration <= 0:
        raise MediaError("unknown duration")
    rotation = 0
    for side in s.get("side_data_list") or []:
        if "rotation" in side:
            rotation = int(side["rotation"])
    rotation = int((s.get("tags") or {}).get("rotate", rotation)) % 360
    pix_fmt = s.get("pix_fmt") or ""
    depth = int(s.get("bits_per_raw_sample") or (10 if "10" in pix_fmt else 12 if "12" in pix_fmt else 8))
    return MediaInfo(
        duration=duration,
        width=int(s["width"]),
        height=int(s["height"]),
        sar=_ratio(s.get("sample_aspect_ratio"), 1.0) or 1.0,
        fps=_ratio(s.get("avg_frame_rate")) or _ratio(s.get("r_frame_rate")) or 24.0,
        codec=s.get("codec_name", ""),
        pix_fmt=pix_fmt,
        color_space=s.get("color_space", "") or "",
        color_transfer=s.get("color_transfer", "") or "",
        color_primaries=s.get("color_primaries", "") or "",
        color_range=s.get("color_range", "") or "",
        rotation=rotation,
        bit_depth=depth,
        title=(fmt.get("tags") or {}).get("title"),
    )

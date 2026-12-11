"""Stream decoded, cropped, downscaled frames from FFmpeg with exact presentation timestamps.

Two sampling modes (research.md R1):

- ``keyframes``: decode only keyframes, keep at most one per ``min_gap`` seconds (survey tier).
- ``fps``: keep ``fps`` frames per second (deep tier). With ``reference_only`` the decoder skips
  non-reference frames (``-skip_frame noref``), which roughly halves decoding work; at 4 fps the
  sampled frame then sits at most a few frames from the ideal instant (research.md R12).

``hwaccel`` names an FFmpeg hardware decoder (see ``decode.choose_hwaccel``). If it yields no frames,
the stream is decoded again in software, and ``decoder`` records which one produced the frames.

SDR sources yield uint8 sRGB frames. HDR (PQ/HLG) sources yield float32 *linear* BT.709 frames after
NumPy tone mapping. Memory is bounded by the batch size regardless of film length.
"""

from __future__ import annotations

import re
import subprocess
import threading
from collections.abc import Iterator
from dataclasses import dataclass, field

import numpy as np

from . import hdr
from .bars import Crop, oriented_size
from .probe import MediaError, MediaInfo, binary

_PTS = re.compile(r"\bn:\s*(\d+)\b.*?\bpts_time:\s*(-?[\d.]+)")


@dataclass
class SamplingPlan:
    mode: str  # "keyframes" | "fps"
    width: int
    fps: float = 4.0
    min_gap: float = 2.0
    start: float = 0.0
    end: float | None = None
    reference_only: bool = False
    hwaccel: str | None = None


def frame_size(info: MediaInfo, crop: Crop | None, width: int) -> tuple[int, int]:
    """Output (w, h) that preserves the display aspect of the picture area."""
    w0, h0 = (crop.w, crop.h) if crop else oriented_size(info)
    sar = info.sar if info.rotation not in (90, 270) else 1 / info.sar
    height = max(8, round(width * h0 / (w0 * sar) / 2) * 2)
    return width, height


@dataclass
class FrameStream:
    path: str
    info: MediaInfo
    plan: SamplingPlan
    crop: Crop | None = None
    batch: int = 32
    times: list[float] = field(default_factory=list, init=False)
    decoder: str = field(default="software", init=False)
    _stderr_tail: list[str] = field(default_factory=list, init=False)

    @property
    def size(self) -> tuple[int, int]:
        return frame_size(self.info, self.crop, self.plan.width)

    @property
    def is_hdr(self) -> bool:
        return self.info.hdr is not None

    def command(self, hwaccel: str | None = None) -> list[str]:
        w, h = self.size
        p = self.plan
        chain = []
        if self.crop:
            chain.append(self.crop.filter())
        if p.mode == "keyframes":
            chain.append(f"select='isnan(prev_selected_t)+gte(t-prev_selected_t\\,{p.min_gap})'")
        else:
            chain.append(f"fps={p.fps}")
        in_range = "pc" if self.info.color_range == "pc" else "tv"
        scale = (
            f"scale={w}:{h}:flags=area:in_color_matrix={self.info.matrix}:in_range={in_range}:out_range=pc"
        )
        chain += [scale, "format=rgb48le" if self.is_hdr else "format=rgb24", "showinfo"]
        cmd = [binary("ffmpeg"), "-hide_banner", "-nostdin", "-nostats", "-loglevel", "info"]
        if hwaccel:
            cmd += ["-hwaccel", hwaccel]
        if p.mode == "keyframes":
            cmd += ["-skip_frame", "nokey"]
        elif p.reference_only:
            cmd += ["-skip_frame", "noref"]
        if p.start > 0:
            cmd += ["-ss", f"{p.start:.3f}"]
        cmd += ["-i", self.path]
        if p.end is not None:
            cmd += ["-t", f"{max(0.1, p.end - p.start):.3f}"]
        cmd += ["-map", "0:v:0", "-an", "-sn", "-dn", "-vf", ",".join(chain), "-fps_mode", "passthrough",
                "-f", "rawvideo", "-"]  # fmt: skip
        return cmd

    def _drain(self, stream) -> None:
        for raw in iter(stream.readline, b""):
            line = raw.decode("utf-8", "replace")
            m = _PTS.search(line)
            if m:
                t = float(m.group(2)) + self.plan.start
                self.times.append(t)
            else:
                self._stderr_tail = [*self._stderr_tail, line.strip()][-12:]

    def __iter__(self) -> Iterator[np.ndarray]:
        """Yield batches (B, H, W, 3): uint8 sRGB, or float32 linear for HDR sources."""
        if self.plan.hwaccel:
            try:
                self.decoder = self.plan.hwaccel
                yield from self._decode(self.plan.hwaccel)
                return
            except MediaError:
                if self.times:
                    raise  # failed part-way; frames were already yielded, so do not start over
                self._stderr_tail, self.times = [], []
        self.decoder = "software"
        yield from self._decode(None)

    def _decode(self, hwaccel: str | None) -> Iterator[np.ndarray]:
        w, h = self.size
        bpp = 6 if self.is_hdr else 3
        frame_bytes = w * h * bpp
        proc = subprocess.Popen(
            self.command(hwaccel), stdout=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=0
        )
        drain = threading.Thread(target=self._drain, args=(proc.stderr,), daemon=True)
        drain.start()
        buf = bytearray(frame_bytes * self.batch)
        view = memoryview(buf)
        produced = 0
        try:
            while True:
                filled = 0
                while filled < len(buf):
                    n = proc.stdout.readinto(view[filled:])
                    if not n:
                        break
                    filled += n
                count = filled // frame_bytes
                if count:
                    produced += count
                    if self.is_hdr:
                        raw = np.frombuffer(buf, np.uint16, count * w * h * 3).reshape(count, h, w, 3)
                        yield hdr.tonemap(raw, self.info.hdr or "pq")
                    else:
                        yield np.frombuffer(buf, np.uint8, count * frame_bytes).reshape(count, h, w, 3).copy()
                if filled < len(buf):
                    break
        finally:
            if proc.poll() is None:
                proc.kill()
            proc.wait()
            drain.join(timeout=5)
        if produced == 0:
            raise MediaError("no frames decoded: " + " | ".join(self._stderr_tail[-3:]))

    def timestamps(self, count: int) -> np.ndarray:
        """Timestamps for the first `count` frames (interpolated if FFmpeg logged fewer)."""
        t = np.asarray(self.times[:count], dtype=np.float64)
        if len(t) == count:
            return t
        if len(t) >= 2:
            step = float(np.median(np.diff(t)))
        else:
            step = self.plan.min_gap if self.plan.mode == "keyframes" else 1 / self.plan.fps
        extra = (t[-1] if len(t) else self.plan.start) + step * np.arange(1, count - len(t) + 1)
        return np.concatenate([t, extra])

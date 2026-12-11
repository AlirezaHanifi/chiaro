"""Choose how FFmpeg decodes a file: hardware where it pays off, software otherwise (research.md R12).

Measured on an Apple M2 (docs/DESIGN.md §5), decoding is what limits the deep tier, and the best choice
depends on the codec. Software H.264 decoding is fast and uses many cores; VideoToolbox H.264 was slower.
HEVC, especially 10-bit, is the reverse: software decoding is slow and hardware is about 4–5× faster.
So hardware is used per codec, only for the codecs listed in ``HW_CODECS``.

``CHIARO_HWACCEL`` overrides the choice: ``off`` (always software), ``auto`` (the default), or an FFmpeg
hwaccel name such as ``videotoolbox``, ``cuda`` or ``vaapi`` to force that method for every codec.
Whatever is chosen, FrameStream retries in software if hardware decoding produces no frames.
"""

from __future__ import annotations

import os
import subprocess
import sys
from functools import cache

from .probe import MediaError, MediaInfo, binary

# Codecs whose software decoders are slow enough that a hardware decoder wins.
HW_CODECS = {"hevc", "vp9", "av1", "prores"}
# The default hardware method per platform; other platforms decode in software unless overridden.
PLATFORM_HWACCEL = {"darwin": "videotoolbox"}


@cache
def available_hwaccels() -> frozenset[str]:
    try:
        out = subprocess.run(
            [binary("ffmpeg"), "-hide_banner", "-hwaccels"], capture_output=True, text=True, check=False
        ).stdout
    except MediaError:
        return frozenset()
    lines = [ln.strip() for ln in out.splitlines()]
    return frozenset(ln for ln in lines if ln and not ln.endswith(":"))


def choose_hwaccel(info: MediaInfo, setting: str | None = None) -> str | None:
    """The FFmpeg ``-hwaccel`` method to use for this file, or None for software decoding."""
    choice = (setting if setting is not None else os.environ.get("CHIARO_HWACCEL", "auto")).strip().lower()
    if choice in ("off", "none", "software", "0", "false"):
        return None
    if choice != "auto":
        return choice if choice in available_hwaccels() else None
    method = PLATFORM_HWACCEL.get(sys.platform)
    if method is None or method not in available_hwaccels():
        return None
    return method if info.codec in HW_CODECS else None

"""Content fingerprint that survives renames and moves but changes when the file content changes.

sha1(size ‖ 64 KiB at the start ‖ 64 KiB at the middle ‖ 64 KiB at the end) — reads 192 KiB at most,
so fingerprinting a 2,000-film library costs seconds, not hours.
"""

from __future__ import annotations

import hashlib
import os
from pathlib import Path

CHUNK = 64 * 1024


def fingerprint(path: Path | str) -> str:
    size = os.path.getsize(path)
    h = hashlib.sha1(str(size).encode(), usedforsecurity=False)
    with open(path, "rb") as f:
        for offset in sorted({0, max(0, size // 2 - CHUNK // 2), max(0, size - CHUNK)}):
            f.seek(offset)
            h.update(f.read(CHUNK))
    return h.hexdigest()[:24]

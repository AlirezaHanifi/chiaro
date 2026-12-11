"""Read Kodi/Jellyfin/Emby `.nfo` movie sidecars (XML). Unknown or malformed files are ignored."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class Sidecar:
    title: str | None = None
    original_title: str | None = None
    year: int | None = None
    directors: list[str] = field(default_factory=list)
    collection: str | None = None
    genres: list[str] = field(default_factory=list)


def candidates(video: Path) -> list[Path]:
    return [video.with_suffix(".nfo"), video.parent / "movie.nfo"]


def _text(node: ET.Element | None) -> str | None:
    if node is None or node.text is None:
        return None
    value = node.text.strip()
    return value or None


def parse(path: Path) -> Sidecar | None:
    try:
        raw = path.read_bytes()
    except OSError:
        return None
    # Some NFOs append a bare URL after the XML; keep only the XML document.
    end = raw.rfind(b"</movie>")
    if end < 0:
        return None
    try:
        root = ET.fromstring(raw[: end + len(b"</movie>")])
    except ET.ParseError:
        return None
    if root.tag != "movie":
        return None
    out = Sidecar(title=_text(root.find("title")), original_title=_text(root.find("originaltitle")))
    year = _text(root.find("year")) or (_text(root.find("premiered")) or "")[:4]
    if year and year.isdigit():
        out.year = int(year)
    out.directors = [d for d in (_text(n) for n in root.findall("director")) if d]
    out.genres = [g for g in (_text(n) for n in root.findall("genre")) if g]
    s = root.find("set")
    if s is not None:
        out.collection = _text(s.find("name")) or _text(s)
    return out


def find_and_parse(video: Path) -> Sidecar | None:
    for p in candidates(video):
        if p.is_file():
            sc = parse(p)
            if sc is not None:
                return sc
    return None

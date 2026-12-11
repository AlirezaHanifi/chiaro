"""A small synthetic collection with known structure, shared by tests and scripts/make_demo_library.py.

- "Demo Saga" (folder franchise, 4 films). Parts 1–2 by Ada Lane are bright and warm; parts 3–4 by
  Ben Ortiz are markedly darker and cooler — the shift the evolution view must surface.
- Two standalone films: a teal-and-orange thriller and a muted grey drama.
- Decoys that must be ignored: a sample file, an extras folder, a too-short clip.
"""

from __future__ import annotations

from pathlib import Path

from synth import Shot, SynthFilm, make

BRIGHT_WARM = ["#e8b86d", "#d98a4e", "#f2d6a2", "#c9a46a"]
DARK_COOL = ["#1f3347", "#2b2f45", "#16252f", "#34465a"]
TEAL_ORANGE = ["#1d6f75", "#e07a3f", "#20808a", "#d9864c"]
MUTED_GREY = ["#8a8a86", "#6f716e", "#9d9b95", "#7c7f7d"]


def _film(colors: list[str], seconds: float = 6.0, credits: float = 0.0, **kw) -> SynthFilm:
    return SynthFilm(shots=[Shot(c, seconds) for c in colors], credits_s=credits, **kw)


SAGA = [
    ("Demo Saga Part One", 2001, "Ada Lane", BRIGHT_WARM),
    ("Demo Saga Part Two", 2002, "Ada Lane", BRIGHT_WARM[::-1]),
    ("Demo Saga Part Three", 2004, "Ben Ortiz", DARK_COOL),
    ("Demo Saga Part Four", 2005, "Ben Ortiz", DARK_COOL[::-1]),
]


def build(root: Path, seconds: float = 6.0) -> dict[str, Path]:
    """Create the demo library under `root`; returns title → video path."""
    out: dict[str, Path] = {}
    for title, year, director, colors in SAGA:
        folder = root / "Demo Saga Collection" / f"{title} ({year})"
        film = _film(colors, seconds, nfo={"title": title, "year": year, "directors": [director]})
        out[title] = make(folder / f"{title.replace(' ', '.')}.{year}.1080p.mkv", film)
    out["Harbor Lights"] = make(
        root / "Harbor Lights (2010)" / "Harbor.Lights.2010.1080p.BluRay.x264.mkv",
        _film(
            TEAL_ORANGE,
            seconds,
            bars=20,
            nfo={"title": "Harbor Lights", "year": 2010, "directors": ["Cora Vint"]},
        ),
    )
    out["Quiet Rooms"] = make(
        root / "Quiet.Rooms.1998.DVDRip.mkv",
        _film(MUTED_GREY, seconds),
    )
    # Decoys.
    make(root / "Harbor Lights (2010)" / "Harbor.Lights.2010.sample.mkv", _film(TEAL_ORANGE[:1], 3))
    make(root / "Harbor Lights (2010)" / "Extras" / "Making Of.mkv", _film(MUTED_GREY[:1], 3))
    make(root / "Tiny Clip (2003).mkv", _film(MUTED_GREY[:1], 3))
    (root / "notes.txt").write_text("not a video")
    return out

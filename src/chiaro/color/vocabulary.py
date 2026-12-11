"""The fixed color vocabulary: 200 named cells partitioning OKLCh.

Every film is described on these same 200 axes, so films are comparable without any clustering and
without changing when the collection grows (Constitution III). The partition is:

    8 lightness bands × (1 neutral cell + 12 hue sectors × 2 chroma levels) = 200 cells

Changing anything here changes every stored histogram: bump `VOCABULARY_VERSION` and the analyzer
versions in `chiaro.analysis.pipeline`.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import cache

import numpy as np

from . import oklab

VOCABULARY_VERSION = 1

L_EDGES = np.array([0.0, 0.18, 0.30, 0.42, 0.54, 0.66, 0.78, 0.90, 1.0])
N_BANDS = len(L_EDGES) - 1
NEUTRAL_MAX_C = 0.035  # below: perceived as grey
VIVID_MIN_C = 0.09  # at/above: vivid, else muted
HUE_OFFSET = 10.0  # sector 0 = [10°, 40°), which contains OKLab red (~29°)
N_SECTORS = 12
PER_BAND = 1 + N_SECTORS * 2
N_CELLS = N_BANDS * PER_BAND

HUE_NAMES = (
    "red", "orange", "amber", "yellow", "green", "teal",
    "cyan", "azure", "blue", "violet", "magenta", "rose",
)  # fmt: skip
NEUTRAL_NAMES = ("black", "charcoal", "dark grey", "slate", "grey", "silver", "light grey", "white")
BAND_WORDS = ("blackened", "very dark", "dark", "deep", "", "bright", "light", "pale")

_BAND_CENTERS = (L_EDGES[:-1] + L_EDGES[1:]) / 2
_LEVEL_CHROMA = (0.06, 0.13)


@dataclass(frozen=True)
class Cell:
    index: int
    band: int
    sector: int  # -1 for neutral
    level: int  # -1 neutral, 0 muted, 1 vivid
    name: str
    hex: str
    lab: tuple[float, float, float]


def sector_center(sector: int) -> float:
    return (HUE_OFFSET + 30.0 * sector + 15.0) % 360.0


@cache
def cells() -> tuple[Cell, ...]:
    out = []
    for band in range(N_BANDS):
        L = float(_BAND_CENTERS[band])
        for k in range(PER_BAND):
            if k == 0:
                sector, level, C, h = -1, -1, 0.0, 0.0
                name = NEUTRAL_NAMES[band]
            else:
                sector, level = (k - 1) // 2, (k - 1) % 2
                C, h = _LEVEL_CHROMA[level], sector_center(sector)
                words = [BAND_WORDS[band], "muted" if level == 0 else "", HUE_NAMES[sector]]
                name = " ".join(w for w in words if w)
            lab = oklab.gamut_map(oklab.from_lch(L, C, h))
            out.append(Cell(band * PER_BAND + k, band, sector, level, name, oklab.lab_to_hex(lab),
                            tuple(round(float(v), 4) for v in lab)))  # fmt: skip
    return tuple(out)


def canonical_lab() -> np.ndarray:
    return np.array([c.lab for c in cells()], dtype=np.float32)


def assign_lch(L: np.ndarray, C: np.ndarray, hue_deg: np.ndarray) -> np.ndarray:
    """Cell index from precomputed lightness, chroma and hue (degrees, any range)."""
    band = np.clip(np.searchsorted(L_EDGES[1:-1], L, side="right"), 0, N_BANDS - 1).astype(np.int16)
    sector = (((hue_deg - HUE_OFFSET) % 360.0) // 30.0).astype(np.int16) % N_SECTORS
    level = (C >= VIVID_MIN_C).astype(np.int16)
    within = np.where(C < NEUTRAL_MAX_C, 0, 1 + sector * 2 + level).astype(np.int16)
    return band * PER_BAND + within


def assign(lab: np.ndarray) -> np.ndarray:
    """OKLab pixels (..., 3) → cell index (...) as int16."""
    a, b = lab[..., 1], lab[..., 2]
    return assign_lch(lab[..., 0], np.hypot(a, b), np.degrees(np.arctan2(b, a)))


def name_of(lab) -> str:
    """Human name for any OKLab color (the name of its cell)."""
    return cells()[int(assign(np.asarray(lab, dtype=np.float32)[None])[0])].name

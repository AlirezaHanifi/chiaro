"""Approximate HDR → SDR tone mapping in NumPy (research.md R10).

Input: 16-bit RGB with PQ (SMPTE ST 2084) or HLG (ARIB STD-B67) transfer in BT.2020 primaries, as
decoded by FFmpeg with no transfer conversion. Output: linear-light BT.709 RGB in [0, 1], with
203 cd/m² mapped to SDR white and highlights rolled off with an extended Reinhard curve.
"""

from __future__ import annotations

from functools import cache

import numpy as np

SDR_WHITE_NITS = 203.0
PEAK_NITS = 1000.0

_BT2020_TO_BT709 = np.array(
    [[1.6605, -0.5876, -0.0728], [-0.1246, 1.1329, -0.0083], [-0.0182, -0.1006, 1.1187]], dtype=np.float32
)
_LUMA_709 = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


@cache
def _pq_lut() -> np.ndarray:
    m1, m2 = 2610 / 16384, 2523 / 4096 * 128
    c1, c2, c3 = 3424 / 4096, 2413 / 4096 * 32, 2392 / 4096 * 32
    e = (np.arange(65536, dtype=np.float64) / 65535.0) ** (1 / m2)
    nits = (np.maximum(e - c1, 0) / (c2 - c3 * e)) ** (1 / m1) * 10000.0
    return (nits / SDR_WHITE_NITS).astype(np.float32)


@cache
def _hlg_lut() -> np.ndarray:
    a, b, c = 0.17883277, 0.28466892, 0.55991073
    e = np.arange(65536, dtype=np.float64) / 65535.0
    scene = np.where(e <= 0.5, e * e / 3.0, (np.exp((e - c) / a) + b) / 12.0)
    # Simplified OOTF: nominal 1000-nit display, system gamma applied per channel.
    nits = PEAK_NITS * scene**1.2
    return (nits / SDR_WHITE_NITS).astype(np.float32)


def tonemap(rgb16: np.ndarray, transfer: str) -> np.ndarray:
    """(..., 3) uint16 HDR → (..., 3) float32 linear BT.709 in [0, 1]."""
    lut = _pq_lut() if transfer == "pq" else _hlg_lut()
    lin2020 = lut[rgb16]
    lin = np.maximum(lin2020 @ _BT2020_TO_BT709.T, 0.0)
    lum = lin @ _LUMA_709
    lw = PEAK_NITS / SDR_WHITE_NITS
    mapped = lum * (1 + lum / (lw * lw)) / (1 + lum)
    scale = np.where(lum > 1e-6, mapped / np.maximum(lum, 1e-6), 1.0)
    return np.clip(lin * scale[..., None], 0.0, 1.0).astype(np.float32)

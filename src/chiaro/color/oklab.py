"""sRGB ⇄ linear light ⇄ OKLab (Björn Ottosson, 2020), vectorized over trailing axis 3."""

from __future__ import annotations

import numpy as np

_M1 = np.array(
    [
        [0.4122214708, 0.5363325363, 0.0514459929],
        [0.2119034982, 0.6806995451, 0.1073969566],
        [0.0883024619, 0.2817188376, 0.6299787005],
    ],
    dtype=np.float64,
)
_M2 = np.array(
    [
        [0.2104542553, 0.7936177850, -0.0040720468],
        [1.9779984951, -2.4285922050, 0.4505937099],
        [0.0259040371, 0.7827717662, -0.8086757660],
    ],
    dtype=np.float64,
)
_M1_INV = np.linalg.inv(_M1)
_M2_INV = np.linalg.inv(_M2)
_M1_32, _M2_32 = _M1.T.astype(np.float32), _M2.T.astype(np.float32)


def _srgb_decode(v: np.ndarray) -> np.ndarray:
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


SRGB8_TO_LINEAR = _srgb_decode(np.arange(256, dtype=np.float64) / 255.0).astype(np.float32)


def srgb8_to_linear(rgb: np.ndarray) -> np.ndarray:
    """uint8 sRGB → float32 linear RGB in [0, 1] (table lookup)."""
    return SRGB8_TO_LINEAR[rgb]


def linear_to_srgb(lin: np.ndarray) -> np.ndarray:
    lin = np.clip(lin, 0.0, 1.0)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)


def linear_to_oklab(lin: np.ndarray) -> np.ndarray:
    """Linear RGB (..., 3) → OKLab (..., 3); float32 in, float32 out."""
    lms = np.asarray(lin, dtype=np.float32) @ _M1_32
    np.cbrt(lms, out=lms)
    return lms @ _M2_32


def srgb8_to_oklab(rgb: np.ndarray) -> np.ndarray:
    return linear_to_oklab(srgb8_to_linear(np.asarray(rgb, dtype=np.uint8)))


def oklab_to_linear(lab: np.ndarray) -> np.ndarray:
    lms = np.asarray(lab, dtype=np.float64) @ _M2_INV.T
    return (lms**3) @ _M1_INV.T


def to_lch(lab: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """OKLab → (L, C, hue in degrees [0, 360))."""
    lab = np.asarray(lab, dtype=np.float64)
    c = np.hypot(lab[..., 1], lab[..., 2])
    h = np.degrees(np.arctan2(lab[..., 2], lab[..., 1])) % 360.0
    return lab[..., 0], c, h


def from_lch(L, C, h) -> np.ndarray:
    rad = np.radians(h)
    return np.stack(np.broadcast_arrays(L, C * np.cos(rad), C * np.sin(rad)), axis=-1).astype(np.float64)


def _in_gamut(lab: np.ndarray, eps: float = 1e-4) -> np.ndarray:
    lin = oklab_to_linear(lab)
    return np.all((lin >= -eps) & (lin <= 1 + eps), axis=-1)


def gamut_map(lab: np.ndarray) -> np.ndarray:
    """Pull out-of-gamut colors inside sRGB by reducing chroma at constant L and hue."""
    lab = np.array(lab, dtype=np.float64, copy=True)
    flat = lab.reshape(-1, 3)
    flat[:, 0] = np.clip(flat[:, 0], 0.0, 1.0)
    bad = ~_in_gamut(flat)
    if bad.any():
        sub = flat[bad]
        lo, hi = np.zeros(len(sub)), np.ones(len(sub))
        for _ in range(18):
            mid = (lo + hi) / 2
            ok = _in_gamut(np.column_stack([sub[:, 0], sub[:, 1] * mid, sub[:, 2] * mid]))
            lo = np.where(ok, mid, lo)
            hi = np.where(ok, hi, mid)
        flat[bad, 1:] = sub[:, 1:] * lo[:, None]
    return lab


def oklab_to_srgb8(lab: np.ndarray) -> np.ndarray:
    srgb = linear_to_srgb(oklab_to_linear(gamut_map(lab)))
    return np.clip(np.round(srgb * 255), 0, 255).astype(np.uint8)


def to_hex(rgb8) -> str:
    r, g, b = (int(v) for v in rgb8)
    return f"#{r:02x}{g:02x}{b:02x}"


def lab_to_hex(lab) -> str:
    return to_hex(oklab_to_srgb8(np.asarray(lab, dtype=np.float64)))


def labs_to_hex(labs: np.ndarray) -> list[str]:
    return [to_hex(c) for c in oklab_to_srgb8(np.asarray(labs, dtype=np.float64).reshape(-1, 3))]

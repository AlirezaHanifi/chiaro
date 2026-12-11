"""Decide which samples count toward the film's look (research.md R4).

- Black frames (fades, slates, gaps) are excluded individually; see `measure.BLACK_*`.
- End credits: the dark run that continues to the end of the film (a short bright tail such as a
  post-credits logo is allowed), tolerating bright interruptions of up to `GAP_S` seconds, lasting at
  least `MIN_CREDITS_S`, and starting no earlier than `CREDITS_FLOOR` of the runtime.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

CREDITS_FLOOR = 0.60  # credits never start before this share of runtime
# Median lightness (L×100) of a credits frame stays below this. Credits are text on a near-black
# background, so their median pixel is black (L≈0–5). A night scene sits around 10–20: at 15 the
# dark final scene of an episode was swallowed into its credits (7 minutes in one real case).
CREDITS_P50_L = 8.0
CREDITS_DARK_SHARE = 80.0  # and its shadow share (L < 0.30) is at least this
GAP_S = 8.0
MIN_CREDITS_S = 20.0


@dataclass
class Exclusions:
    keep: np.ndarray  # bool per sample
    black: np.ndarray
    credits: np.ndarray
    credits_start: float | None

    def summary(self, duration: float) -> dict:
        n = max(1, len(self.keep))
        return {
            "black_share": round(float(self.black.mean() if len(self.black) else 0) * 100, 2),
            "credits_start": None if self.credits_start is None else round(self.credits_start, 2),
            "credits_share": round(
                0 if self.credits_start is None else (duration - self.credits_start) / duration * 100, 2
            ),
            "kept_samples": int(self.keep.sum()),
            "total_samples": n,
        }


def detect_credits(t: np.ndarray, l_p50: np.ndarray, shadows: np.ndarray, duration: float) -> float | None:
    if len(t) == 0:
        return None
    dark = (l_p50 < CREDITS_P50_L) & (shadows >= CREDITS_DARK_SHARE)
    floor = duration * CREDITS_FLOOR
    start = None
    last_dark_t = None
    # Walk backwards from the end while samples are dark or brief bright gaps.
    for i in range(len(t) - 1, -1, -1):
        if t[i] < floor:
            break
        if dark[i]:
            start = t[i]
            last_dark_t = t[i]
        elif last_dark_t is None:
            # Allow a short non-dark tail (post-credit scene or logo) only if it is brief.
            if duration - t[i] > GAP_S * 3:
                break
        elif last_dark_t - t[i] > GAP_S:
            break
    if start is None or duration - start < MIN_CREDITS_S:
        return None
    return float(start)


def compute(
    t: np.ndarray, black: np.ndarray, l_p50: np.ndarray, shadows: np.ndarray, duration: float
) -> Exclusions:
    credits_start = detect_credits(t, l_p50, shadows, duration)
    credits = t >= credits_start if credits_start is not None else np.zeros(len(t), dtype=bool)
    keep = ~(black | credits)
    if keep.sum() < max(3, 0.1 * len(t)):
        # A (nearly) all-dark film: measuring something beats measuring nothing.
        keep = ~credits if (~credits).sum() >= 3 else np.ones(len(t), dtype=bool)
    return Exclusions(keep=keep, black=black, credits=credits, credits_start=credits_start)

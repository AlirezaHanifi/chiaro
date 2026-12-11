"""The metric registry: the single definition of every measurement Chiaro reports (Constitution II).

Values are stored and served in *display units* (e.g. brightness 0–100), so the API, the UI and
exports agree. `scale` is a fixed reference spread used to make metrics comparable in similarity
computations; it never depends on the collection.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class Metric:
    key: str
    name: str
    short: str  # one-line meaning for tooltips
    definition: str  # how it is computed
    unit: str
    direction: str  # how to read "higher"
    range: tuple[float, float]  # typical display range for axes
    scale: float  # reference spread for similarity (display units)
    tier: str = "survey"  # first tier that produces it
    signed: bool = False
    similarity: bool = True  # part of the film descriptor

    def to_dict(self) -> dict:
        return asdict(self)


REGISTRY: dict[str, Metric] = {
    m.key: m
    for m in [
        Metric(
            "brightness", "Brightness", "How light the picture is on average.",
            "Mean OKLab lightness L of the picture area (bars removed), per sample; the film value "
            "is the time-weighted mean over samples, excluding black frames and end credits.",
            "L×100", "Higher is lighter. 0 is black, 100 is white.", (0, 80), 8.0,
        ),
        Metric(
            "contrast", "Contrast", "How much lightness varies within a frame.",
            "Standard deviation of OKLab L across the pixels of each frame (RMS contrast), averaged "
            "over the film.", "L×100", "Higher means stronger light–dark separation within shots.",
            (0, 35), 4.0,
        ),
        Metric(
            "dynamic_range", "Tonal range", "Spread between the darkest and brightest tones in a frame.",
            "P95 minus P5 of OKLab L within each frame, averaged over the film.", "L×100",
            "Higher means deep shadows and bright highlights coexist in frames.", (0, 90), 10.0,
        ),
        Metric(
            "shadows", "Shadow share", "Share of the image in deep shadow.",
            "Share of pixels with OKLab L below 0.30 (roughly the darkest 10% of the tonal scale "
            "on a display), averaged over the film.", "%", "Higher means a darker, low-key look.",
            (0, 80), 10.0,
        ),
        Metric(
            "highlights", "Highlight share", "Share of the image in bright highlights.",
            "Share of pixels with OKLab L above 0.80, averaged over the film.", "%",
            "Higher means a brighter, high-key look.", (0, 40), 5.0,
        ),
        Metric(
            "colorfulness", "Colorfulness", "How vivid and varied the colors look.",
            "Hasler–Süsstrunk colorfulness M of each frame in sRGB (≈0 grey, 15 slightly colorful, "
            "33 moderately, 45 averagely, 59 quite, 82+ highly colorful), averaged over the film.",
            "M", "Higher is more colorful.", (0, 90), 8.0,
        ),
        Metric(
            "saturation", "Saturation", "Average color intensity of pixels.",
            "Mean OKLab chroma C = √(a²+b²) over pixels, ×100.", "C×100",
            "Higher means more saturated color; 0 is greyscale.", (0, 15), 1.5,
        ),
        Metric(
            "warmth", "Warmth", "Warm (yellow–orange) versus cool (blue) cast.",
            "Mean OKLab b (yellow–blue axis) over pixels, ×100.", "b×100",
            "Positive is warm, negative is cool; 0 is neutral.", (-6, 8), 1.2, signed=True,
        ),
        Metric(
            "tint", "Tint", "Magenta versus green cast.",
            "Mean OKLab a (green–red/magenta axis) over pixels, ×100.", "a×100",
            "Positive leans magenta/red, negative leans green.", (-4, 5), 0.8, signed=True,
        ),
        Metric(
            "teal_orange", "Teal & orange", "How much of the color sits in the teal/orange pairing.",
            "Share of total chroma carried by pixels with hue in 35–85° (skin/orange) or "
            "180–250° (teal/cyan/azure) in OKLCh.", "%",
            "Higher means a stronger complementary teal–orange grade.", (0, 100), 10.0,
        ),
        Metric(
            "palette_diversity", "Palette diversity", "How many distinct colors the film uses.",
            "Normalized Shannon entropy of the film's histogram over the 200-cell color vocabulary "
            "(0 = one color, 100 = all cells equally used).", "%",
            "Higher means a broader palette; lower means a restricted, consistent one.", (20, 90), 6.0,
        ),
        Metric(
            "cut_rate", "Cutting rate", "How often the shot changes.",
            "Detected cuts per minute of picture (deep analysis only).", "/min",
            "Higher means faster editing.", (0, 30), 4.0, tier="deep", similarity=False,
        ),
        Metric(
            "shot_length", "Median shot length", "Typical duration of a shot.",
            "Median time between detected cuts (deep analysis only).", "s",
            "Higher means longer takes.", (0, 20), 2.0, tier="deep", similarity=False,
        ),
    ]
}  # fmt: skip

# Per-sample metrics computed for every frame (in this column order in samples.npz / series.npz).
SAMPLE_METRICS: tuple[str, ...] = (
    "brightness", "contrast", "dynamic_range", "shadows", "highlights",
    "colorfulness", "saturation", "warmth", "tint", "teal_orange",
)  # fmt: skip

DESCRIPTOR_METRICS: tuple[str, ...] = tuple(k for k in SAMPLE_METRICS if REGISTRY[k].similarity)


def as_list() -> list[dict]:
    return [m.to_dict() for m in REGISTRY.values()]

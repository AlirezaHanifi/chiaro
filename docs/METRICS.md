# Measurements

How Chiaro turns a video file into numbers, and how to read them. The table of measures is
generated from `src/chiaro/analysis/metrics.py`. Run `uv run python scripts/gen_metrics_doc.py` after
changing the registry; `tests/unit/test_docs.py` fails if you forget. Everything else here is
hand-written, so update it in the same change as the code it describes.

## From file to samples

| | Survey tier | Deep tier |
|---|---|---|
| Frames read | keyframes only (`-skip_frame nokey`), at most one per 2 s | reference frames only (`-skip_frame noref`), resampled to 4 samples a second |
| Frame size | 256 px wide | 192 px wide |
| Typical speed | a feature film in under a minute on one worker | several minutes on one worker |
| Adds | — | shot changes, cutting rate, shot length; refines every survey value |

The survey runs first for the whole collection, so every film becomes explorable quickly. The deep
tier then works through the queue in the background (it can be turned off in Status → Settings).
A film page always shows the best tier available. Both tiers write the same kinds of results, so
views do not care which tier they read.

Before measuring, each sample is cleaned up:

1. **Letterbox and pillarbox bars are cropped.** Bars are detected once per file from a spread of
   frames and removed before any pixel is counted. The film gets a `letterboxed` or `pillarboxed`
   flag.
2. **HDR is tone-mapped.** PQ/HLG sources are mapped to SDR in NumPy with an approximate
   operator. FFmpeg builds without zscale are common, so it does not depend on them. The film gets
   `hdr_tonemapped`, and comparisons with SDR films show a caveat.
3. **Black frames are dropped.** A sample with mean L < 0.06 and P95 L < 0.15 (OKLab) is a fade,
   slate or gap. It counts toward runtime but not toward any film value.
4. **End credits are dropped.** Credits must be a dark run (median L×100 < 8, so the median pixel
   is near black, and shadow share ≥ 80%) that starts at or after 60% of the runtime, runs at
   least 20 s, and reaches the end (within 24 s). A night scene (median L×100 around 10–20) is
   not credits, even when it runs into them. Credits are shaded in the curves and excluded from film values (`credits_detected`).

## Color: OKLab and the fixed vocabulary

All color math happens in **OKLab**, a perceptual space where equal distances look roughly equally
different and lightness (L) does not leak into hue. Values are shown ×100 (L 0–100; a and b
roughly −40…+40).

Every pixel is assigned to one of **200 fixed color cells**:

- 8 lightness bands (edges at L = 0.18, 0.30, 0.42, 0.54, 0.66, 0.78, 0.90);
- per band, 1 neutral cell (chroma < 0.035), plus 12 hue sectors of 30° starting at 10°, each
  split into muted (chroma < 0.09) and vivid;
- sector names: red, orange, amber, yellow, green, teal, cyan, azure, blue, violet, magenta, rose.

The vocabulary is defined once and never learned from data. Two films analyzed a year apart are
therefore described in the same terms. Palettes, the color timeline, the hue ring, similarity and
the style map all build on this shared histogram. A film's **palette** clusters its cell
histogram (weighted k-means in OKLab), and each swatch's share is the fraction of picture area it
covers.

## Along the runtime

Each analysis also stores the film on a normalized timeline of **360 bins** (one per 1/360th of the
runtime). Each bin holds the vocabulary histogram and every per-sample measure as raw sums, so any
coarser resolution can be derived exactly. This is how Compare lines up "the same point in the
story" in films of different lengths, and how the film page draws its curves.

## Film values and the spread of moments

A film value is the time-weighted mean of its samples, after the exclusions above. Every
per-sample measure also carries P10, P50 and P90 across the film's moments. The faint bars in
charts show the P10–P90 range: a film with a dark middle act and bright bookends has a wide bar
even if its mean looks ordinary.

## The measures

<!-- metrics:start -->
| Measure | Key | Unit | Tier | In similarity | Definition | Reading it |
|---|---|---|---|---|---|---|
| Brightness | `brightness` | L×100 | survey | yes | Mean OKLab lightness L of the picture area (bars removed), per sample; the film value is the time-weighted mean over samples, excluding black frames and end credits. | Higher is lighter. 0 is black, 100 is white. |
| Contrast | `contrast` | L×100 | survey | yes | Standard deviation of OKLab L across the pixels of each frame (RMS contrast), averaged over the film. | Higher means stronger light–dark separation within shots. |
| Tonal range | `dynamic_range` | L×100 | survey | yes | P95 minus P5 of OKLab L within each frame, averaged over the film. | Higher means deep shadows and bright highlights coexist in frames. |
| Shadow share | `shadows` | % | survey | yes | Share of pixels with OKLab L below 0.30 (roughly the darkest 10% of the tonal scale on a display), averaged over the film. | Higher means a darker, low-key look. |
| Highlight share | `highlights` | % | survey | yes | Share of pixels with OKLab L above 0.80, averaged over the film. | Higher means a brighter, high-key look. |
| Colorfulness | `colorfulness` | M | survey | yes | Hasler–Süsstrunk colorfulness M of each frame in sRGB (≈0 grey, 15 slightly colorful, 33 moderately, 45 averagely, 59 quite, 82+ highly colorful), averaged over the film. | Higher is more colorful. |
| Saturation | `saturation` | C×100 | survey | yes | Mean OKLab chroma C = √(a²+b²) over pixels, ×100. | Higher means more saturated color; 0 is greyscale. |
| Warmth | `warmth` | b×100 | survey | yes | Mean OKLab b (yellow–blue axis) over pixels, ×100. | Positive is warm, negative is cool; 0 is neutral. |
| Tint | `tint` | a×100 | survey | yes | Mean OKLab a (green–red/magenta axis) over pixels, ×100. | Positive leans magenta/red, negative leans green. |
| Teal & orange | `teal_orange` | % | survey | yes | Share of total chroma carried by pixels with hue in 35–85° (skin/orange) or 180–250° (teal/cyan/azure) in OKLCh. | Higher means a stronger complementary teal–orange grade. |
| Palette diversity | `palette_diversity` | % | survey | yes | Normalized Shannon entropy of the film's histogram over the 200-cell color vocabulary (0 = one color, 100 = all cells equally used). | Higher means a broader palette; lower means a restricted, consistent one. |
| Cutting rate | `cut_rate` | /min | deep | no | Detected cuts per minute of picture (deep analysis only). | Higher means faster editing. |
| Median shot length | `shot_length` | s | deep | no | Median time between detected cuts (deep analysis only). | Higher means longer takes. |
<!-- metrics:end -->

## Flags (caveats a reader must see)

| Flag | Meaning | Effect in the UI |
|---|---|---|
| `hdr_tonemapped` | Source is HDR; values come from an approximate SDR mapping | ⚠ in comparisons |
| `monochrome` | Mean saturation below 1.2 C×100: effectively black-and-white | ⚠ in comparisons; color measures are not meaningful |
| `few_samples` | Fewer than 50 usable samples after exclusions | ⚠ in comparisons |
| `letterboxed` / `pillarboxed` | Bars were detected and cropped | informational |
| `credits_detected` | End credits found and excluded | informational; shaded in curves |
| `sparse_keyframes` | Survey found far fewer keyframes than expected (long GOP); the deep tier fixes it | informational |

## Similarity, distinctiveness and the style map

Look-alikes, the compare matrix, distinctiveness and the style map all use one distance between
films:

    d² = Hellinger(vocabulary histograms)²
       + (0.5  · RMS of measure differences, each ÷ its reference scale)²
       + (0.25 · RMS of brightness-arc shape differences ÷ the brightness scale)²

    similarity = 100 · exp(−d² / (2 · 0.5²))

- The **reference scale** of each measure (registry field `scale`) is a fixed, roughly
  "noticeable difference across films" amount, e.g. 8 L×100 for brightness. It is never derived
  from your collection, so the similarity of two films does not change when you add a third.
- The **brightness arc** is the film's brightness in 12 runtime segments with its mean removed. It
  captures shape (dark middle, bright finale), not level.
- **Distinctiveness** is 100 minus the mean similarity to the film's 10 nearest films (fewer in
  a smaller collection). A film with one close twin therefore scores clearly below 100. Unlike similarity, it depends on the collection by definition, so it is computed when
  asked and never stored on a film.
- The **style map** is classical MDS on the same distances, normalized to −1…1. Its axes are
  labelled with the measure each axis correlates with most strongly (when |r| ≥ 0.4).

Calibration, on the demo library: the same shots in a different order score 70–90, and films with
no colors in common score near 0. Retune `METRIC_WEIGHT`, `ARC_WEIGHT` and `SIGMA` in
`insights/similarity.py` only together with `specs/001-film-visual-atlas/research.md` (R6).

## Evolution of a group

For a franchise, director or collection, films are ordered by year. For every consecutive pair and
every similarity measure, the change is scaled by the reference scale. The palette change is
measured as Hellinger distance. The largest changes become **shifts** (sorted by scaled size), with
a plain sentence such as "Part Three is darker than Part Two: brightness 77.5 → 30.5". When a group
has more than one director, each director's films form an **era**, described by how it differs
from the rest of the group.

## Versioning

Each tier has a version in `analysis/pipeline.py` (`VERSIONS`). Bump it when a change alters what
a stored number means. The planner then re-queues every film for that tier, and old artifacts stay
until the new ones replace them. Changing the vocabulary also requires bumping
`VOCABULARY_VERSION`.

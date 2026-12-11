# Research: Film Visual Atlas

Decisions for the product. Each entry gives the decision, the reasons, and the alternatives
considered. Performance figures were measured on an Apple M2 laptop with FFmpeg 9 on 1080p H.264
sources (5-minute excerpt and full 2-hour films).

## R1. How to sample a film: two tiers

**Decision**: *Survey* decodes keyframes only (`-skip_frame nokey`), at most one sample per 2 s, at
256 px width. *Deep* decodes reference frames in software or hardware and keeps 4 samples/s at
192 px width. Survey runs for every film first; deep follows when the queue has no survey work left.

**Rationale**: keyframe-only decoding measures about 470× realtime, versus about 52× for a full
decode with 4 fps decimation. A 2-hour film is surveyed in about 15 to 25 s with roughly 1,500 to
3,000 samples. That is statistically plenty for film-level color and tone. It is not enough for
cutting rate, because keyframes are not shot boundaries. Deep sampling at 4/s resolves cuts to
±0.25 s.

**Alternatives**: fixed-interval seeking is slow per seek and misses short shots; parallel chunked
decode of one film gives no gain on 4 cores (decode is already multithreaded); the FFmpeg
scene-change filter (`scdet`) only gives cuts, not frames.

## R2. Color space and measurements

**Decision**: convert sRGB (decoded with the source's matrix, BT.601 vs BT.709, and range) to linear
light via LUT, then to OKLab. All color and tone measurements use OKLab L, a, b, and chroma
C = √(a²+b²). Colorfulness uses the Hasler–Süsstrunk statistic on sRGB, because that is how it is
defined and validated.

**Rationale**: OKLab is perceptually uniform enough that "brightness 0.40 vs 0.48" and "ΔE 0.03"
mean the same thing everywhere. It is cheap (two 3×3 matrices and a cube root) and has a
well-defined inverse for display.

**Alternatives**: HSV/HSL (not perceptual, unstable hue at low chroma); CIELAB (similar, but worse hue
linearity in blues); CAM16-UCS (better, but much heavier for a marginal gain here).

## R3. A fixed color vocabulary instead of learned palettes

**Decision**: partition OKLCh into 200 fixed cells: 8 lightness bands × (1 neutral cell + 12 hue
sectors × 2 chroma levels). Every frame is described by its share of pixels in each cell, plus the
mean OKLab of the pixels in each cell. A film's palette for display is a weighted k-means over its
200 cell means (instant). Cells carry human names ("deep muted teal"). A film's recurring *moods*
come from a non-negative matrix factorization of its own per-bin histograms (plain NumPy, a
deterministic start), at most 5 moods, none under 4% of picture time.

**Rationale**: k-means codebooks per film (or per collection) are not comparable across films. A
per-collection codebook changes when a film is added, which violates Constitution III. A fixed
vocabulary gives every film a histogram on the same axes, so similarity, aggregation by group,
and Patterns are simple vector maths, and adding a film never touches another film.

**Alternatives**: per-film k-means (not comparable); global k-means on the collection (moves with the
collection, needs re-runs); fine uniform 3-D grid in OKLab (thousands of mostly empty cells,
including many outside the gamut, and noisy comparisons); CLIP-style learned embeddings (opaque,
heavy, and against Principle II).

## R4. What to exclude before summarizing

**Decision**:
- **Bars**: before the survey, about 24 keyframes are grabbed at spread-out times in grayscale. A
  row or column is picture when its mean brightness is above a threshold in at least 25% of the
  non-dark frames, so burned-in subtitles inside a bar do not count as picture. The crop is applied
  in the FFmpeg filter graph.
- **Black frames**: excluded when mean L < 0.06 and P95 L < 0.15.
- **Credits**: the trailing span where the median lightness stays under 8 (on a 0 to 100 scale) and
  at least 80% of pixels are in shadow, that runs to the end of the film (a brief bright tail, such
  as a logo or post-credits scene, is allowed), tolerating gaps up to 8 s, lasting at least 20 s,
  and starting no earlier than 60% of the runtime.
- Excluded spans are recorded and shown; series still show them (shaded).

**Rationale**: bars and credits otherwise dominate "darkness" comparisons (a 2.39:1 film in a 16:9
frame is 25% black; credits can be 5 to 10% of runtime). The 60% floor keeps credits that begin
well before the last 20%, and the low median keeps a dark final scene from counting as credits.

**Alternatives**: OCR-based credit detection (heavy, language-dependent); fixed trimming of the
last N minutes (wrong for most films).

## R5. Shot detection (deep tier)

**Decision**: per sample, a cut score combines a vocabulary-histogram distance (L1/2) and a 4×4
spatial mean-L difference. A cut fires where the score exceeds both an absolute floor and a
multiple of the local median (adaptive), with non-maximum suppression at 0.5 s.

**Rationale**: adaptive thresholds avoid false cuts in handheld or flashing scenes; the vocabulary
histogram is already computed.

**Alternatives**: FFmpeg `scdet` (fixed threshold, a second decode pass, or awkward metadata
parsing); deep-learning shot detectors (TransNetV2: accurate but heavy dependency).

## R6. Similarity, distinctiveness, style map

**Decision**: a film descriptor whose Euclidean distance is
d² = Hellinger(palette histograms)² + (0.5 · RMS of metric differences in reference scales)² +
(0.25 · RMS of brightness-arc shape differences in brightness scales)². Similarity =
100 · exp(−d²/2σ²) with σ = 0.5. Reference scales are fixed in the metric registry. Each block is
normalized (Hellinger is bounded by 1; the other two are root-mean-square), so adding a metric or
changing the arc resolution does not silently re-weight the palette. Calibration on the demo
library: the same shots in a different order score about 70 to 90, films with no colors in common
score about 0. Distinctiveness = 100 minus the mean similarity to the 10 nearest other films. The
style map is classical MDS on the distance matrix, cached per collection state. A TV show is one
map point whose descriptor is the mean of its episodes' histograms, metric values and arcs; its
episodes are projected onto the same map. With fewer than 4 titles but at least 4 items, the map
lays out every item and places each show at the mean of its episodes.

**Rationale**: √-histograms make Euclidean distance the Hellinger distance (well behaved for
distributions). Fixed scales keep pairwise similarity stable as films are added. MDS respects the
same distances the "look-alikes" list uses, so the map and the list agree.

**Alternatives**: z-scoring by collection (unstable as the collection grows); t-SNE/UMAP (adds a
heavy dependency and distorts global layout); Earth Mover's Distance on colors (better
perceptually, O(n³) per pair; the √-histogram over perceptual cells is a good, cheap proxy).

## R7. Storage

**Decision**: SQLite for catalog, jobs, measurements, and per-analysis `summary_json`. NumPy `.npz`
artifacts for arrays (per-sample metrics, 360-bin series, vocabulary series) and a small
`looks.json` for moods and per-still palettes. JPEG for stills and a 10×10 sprite of 100 small
frames at runtime percentiles for hover previews.

**Rationale**: SQLite is zero-administration, transactional, and fast for 2,000 rows. Arrays are
loaded only by detail and compare views. File artifacts are keyed by content fingerprint, so a
renamed file keeps them.

**Alternatives**: DuckDB/Parquet (great for analytics, but a heavier dependency and weaker for many
small transactional writes from workers); Postgres (needs a server; not local-first friendly).

## R8. Job execution

**Decision**: jobs live in SQLite (`queued → running → done|failed`, with a lease that the worker
renews with progress). A dispatcher thread in the server claims jobs by priority and runs them in a
`ProcessPoolExecutor` (default workers = max(1, cores ÷ 4); FFmpeg decode is multithreaded). Workers
write artifacts and results themselves, in one transaction at the end. On startup, jobs with an
expired lease go back to `queued`. A job is retried up to 3 times, except when the media itself
cannot be read.

**Rationale**: crash-safe and resumable with no extra service; a failed film never blocks the queue.

**Alternatives**: Celery/RQ (needs a broker); asyncio subprocesses only (NumPy work would block the
event loop).

## R9. Metadata sources

**Decision**: layered sources with per-field provenance, from lowest to highest precedence:
`filename` (title, year from file name after removing release tokens), `folder` (a folder name
that carries a year, and a parent folder holding at least 2 films that is not itself a film folder
becomes a *franchise* candidate), `online` (Wikidata, R16), `nfo` (Kodi/Jellyfin `movie.nfo` or
`<file>.nfo`: title, originaltitle, year/premiered, director, set, genre), then `user` (edits in
the UI, never overwritten). Directors and franchises become groups. Episodes are recognized by
`SxxEyy` (or `1x02`) in the file name; episodes of one show form a franchise group wherever their
files are.

**Rationale**: it works offline with media-center libraries people already maintain, and it is
correctable. A source may only overwrite a value set by an equal or lower-ranked source, so
rescans refresh names but never undo the owner's edits.

**Alternatives**: TMDB/OMDb lookups (API keys, accounts, more data sent; Wikidata needs none).

## R10. HDR

**Decision**: when the transfer is PQ (smpte2084) or HLG (arib-std-b67), decode as 16-bit RGB
without transfer conversion. In NumPy: apply the inverse PQ/HLG EOTF to get nits, convert BT.2020 to
BT.709 primaries in linear light, map 203 nits to SDR white, and compress highlights with an extended
Reinhard curve (peak 1000 nits). Flag the film `hdr_tonemapped` (approximate, comparable with
caution).

**Rationale**: the FFmpeg on many machines lacks `zscale`/`libplacebo`. A NumPy implementation is
about 30 lines and deterministic.

**Alternatives**: require zscale (excludes common installs); skip HDR (excludes a growing share of
4K libraries).

## R11. Frontend

**Decision**: React 19 + TypeScript + Vite, React Router for URL state, TanStack Query for API
caching. Charts are hand-built SVG (small multiples, dot-range plots, connected series) and Canvas
(color strips, share cards). A categorical palette validated for color-vision deficiency, one axis
per chart, hover tooltips, and metric definitions on every label.

**Rationale**: views are interactive and chart-heavy; a charting library would fight the custom
encodings (color strips, palettes) and add weight.

**Alternatives**: Svelte (also fine; React chosen for ecosystem familiarity); server-rendered
HTMX (hover-rich linked charts become ad-hoc scripts); Plotly/ECharts (heavy, generic look).

## R12. Decoding for the deep tier

**Decision**: decode only reference frames (`-skip_frame noref`). Choose the decoder per codec:
hardware (VideoToolbox on macOS) for HEVC, VP9, AV1 and ProRes, software for everything else. If
the hardware decoder yields no frames, decode again in software. `CHIARO_HWACCEL` overrides the
choice (`off`, or a method name such as `cuda` or `vaapi` on Linux). Measure in two threads that
overlap decoding. The decoder used is recorded in each analysis summary.

**Rationale**: profiling (docs/DESIGN.md §5) shows decoding, not measurement, is the limit.
Skipping non-reference frames roughly halves software decode cost. At 4 samples a second the chosen
frame moves by a few frames at most, and on a test segment the measures move by less than 0.4 on a
0 to 100 scale. Hardware decoding is not uniformly faster: on an M2, VideoToolbox decodes 10-bit
HEVC about 5× faster than software, but H.264 3× slower, because software H.264 already uses every
core. A per-codec rule captures that without a calibration step.

**Alternatives**: GPU scaling (`scale_vt`) before download is slower than plain download for these
sizes. Lowering the deep sample rate would change what the tier measures. Hardware for every codec
is slower for H.264.

## R13. Choosing a folder from a browser page

**Decision**: the server, which runs on the same computer, does the choosing. It either opens the OS
dialog (`osascript … choose folder` or `choose file` on macOS, `zenity`/`kdialog` on Linux) and
returns the chosen paths, or lists folders and video files for an in-app browser.

**Rationale**: a web page cannot learn absolute paths. `webkitdirectory` hands over file handles,
not a path, and asks to "upload" thousands of files. The server already reads the disk, so listing
folder names adds no new capability. Refusing these endpoints under `--allow-remote` keeps that
capability from reaching other machines.

**Alternatives**: a desktop wrapper (Tauri/Electron) for native dialogs: much more machinery for one
dialog.

## R14. Single-command start

**Decision**: GNU Make with stamp files (`.venv/.synced`, `web/node_modules/.installed`) and the
built `index.html` as real targets.

**Rationale**: Make already decides "rebuild only what changed", is preinstalled on macOS (Xcode
CLT) and Linux, and documents itself (`make help`). A Python launcher would have to reimplement
dependency tracking. `just` or `task` would add a prerequisite.

**Alternatives**: ship the built web app in git so Node is never needed (build output in review
diffs, and it can go stale; the wheel already includes the static files for a future package).

## R15. Port already in use

**Decision**: probe `/api/health` on the port. If it is a Chiaro with the same data dir, open it and
exit. If not, explain and suggest the next port.

**Rationale**: the most common cause is a Chiaro already running in another terminal. Opening it is
what the owner wanted anyway.

## R16. Matching titles online (Wikidata)

**Decision**: the only network access is opt-in matching against Wikidata (free, no account or key,
CC0 data), sending only a title and, for films, a year, with a generic `Chiaro/<version>` User-Agent.
The *Match titles online* setting runs it after each scan; the Find match controls run it on
request. A film candidate is a Wikidata item of a film type; it scores by title (exact, or partial),
year (equal, one off, or far), and whether it names a director. It is applied automatically only on
an exact title and an exact year with no other record close. A series candidate must equal the
show's title and clearly lead the other series with that name: the only one, or at least 3× the
sitelinks of the runner-up. Two to four same-named shows too close to call are settled by which
show's episode list covers at least 80% of the library's (season, episode) pairs and strictly more
than every other candidate; anything still unclear is left to the owner. Episodes come from the
show's seasons (P527 "has part", ordinal in P1545) and their episodes, or from episode items that
name the show (P179); each gives its title, air year (P577) and directors (P57), and an episode
without a director takes the show's, then the creators' (P170). Items that name another series are
ignored. Requests wait and retry when Wikidata asks clients to slow down.

**Rationale**: file names are messy, so the same film gets different titles and years, and shows
rarely carry a year. A stable id lets edits, groups and shares agree on a title. Same-named shows
(The Office, US and UK) are common, and wrong matches are worse than none, so doubt means asking.

**Alternatives**: TMDB or OMDb (keys, accounts, terms); matching on year alone for shows (shows
rarely carry one); always auto-picking the best score (wrong matches look right).

## R17. Share cards in the browser

**Decision**: cards are drawn on canvas from data the page already holds, in three sizes (post 1080×1350, story
1080×1920, wide 1600×900) and two themes. `drawFit` sizes each frame box from the image's aspect
ratio and centers it; a frame narrower than 1:1 in a strip of tiles may lose at most 10% from each
side. Several cards download as one `.zip` written by a small store-only writer (PNG is already
compressed), or copy as one stitched sheet because the clipboard holds one image. Lines highlighted
in the compare runtime chart live in the URL and are colored on the card.

**Rationale**: nothing leaves the machine, no server rendering or headless browser is needed, and
the card matches the chart. Cropping to fill fixed boxes cuts faces and titles; fitting never does.

**Alternatives**: server-side rendering (needs a headless browser or a drawing stack); a zip library
(dependency for ~100 lines); animated or video exports (out of scope).

## R18. Seasons and Patterns

**Decision**: a series is the franchise group whose members are all episodes. Season summaries
(count, palette, strips, median of each measure) are computed at query time from the episodes'
stored values. Patterns plots one measure against release year or against another measure, one dot
per episode or per show, with a Pearson r and least-squares line computed per request. It opens on
a measure for x when the titles span less than five years, preferring shot length, then cutting
rate.

**Rationale**: a season's episodes share a year, so a measure against year says nothing; two
measures against each other do ("do darker titles cut faster?"). Computing at query time keeps every
stored value independent of other films.

**Alternatives**: storing season rows (breaks Principle III when an episode changes); a regression
library (a few lines of NumPy suffice).

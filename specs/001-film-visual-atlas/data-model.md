# Data Model: Film Visual Atlas

Storage is one SQLite database (`<data>/chiaro.db`) plus artifact files under `<data>/`. The schema
is `src/chiaro/db/migrations/0001_initial.sql`. Times are UTC ISO-8601 strings; durations are
seconds (float).

## Entities and tables

### libraries

A source: a folder (scanned recursively) or one video file. The table keeps the name `libraries`.

| column | type | notes |
|---|---|---|
| id | integer pk | |
| path | text unique | absolute, normalized; must exist when added |
| kind | text | `folder` · `file` (default `folder`) |
| enabled | integer (bool) | a removed source is disabled, not deleted; its files show as offline |
| added_at, last_scan_at | text | |

### media_files

One video file. Identity is the **fingerprint**, not the path.

| column | type | notes |
|---|---|---|
| id | integer pk | |
| library_id | fk → libraries | cascade on delete |
| fingerprint | text unique | first 24 hex characters of `sha1(size ‖ 64 KiB at the start ‖ 64 KiB at the middle ‖ 64 KiB at the end)` |
| path | text unique | current absolute path |
| size, mtime | integer, real | quick change detection before re-fingerprinting |
| film_id | fk → films null | |
| present | integer (bool) | false when not found at last scan ("offline") |
| ignored_reason | text null | `short`, `sample`, `extras`, `hidden`, `unreadable`, `excluded` |
| force_include | integer | `1` owner included it, `-1` owner left it out, `0` rules decide |
| probe_json | text | duration, width, height, sar, fps, codec, pix_fmt, color_space/transfer/primaries/range, rotation |
| current_analysis_id | fk → analyses null | best current-version analysis (deep over survey) |
| first_seen_at, last_seen_at | text | |

Rules: on scan, a path with unchanged `(size, mtime)` keeps its row. If the path is new, its
fingerprint is computed; if the fingerprint already exists, the row is **moved** (path updated, no
re-analysis), which also reconnects the files of a removed source when they are added again from
anywhere. If the content at a known path changed, a new fingerprint creates a new row, and the old
row becomes not present. Ignore rules are evaluated on every scan, so changing the minimum length
applies to files already seen; `force_include` overrides them.

### films

A film, or one episode of a series.

| column | type | notes |
|---|---|---|
| id | integer pk | |
| title, original_title, sort_title | text | an episode's `title` stays `Show S01E02` |
| year | integer null | an episode's air year once matched online |
| genres | text (JSON array) | |
| provenance | text (JSON) | `{field: "filename"\|"folder"\|"online"\|"nfo"\|"user"}`, in rising precedence |
| primary_media_id | fk → media_files | the file used for comparisons: present, not ignored, highest resolution, then largest |
| season, episode | integer null | set for episodes |
| episode_title | text null | the episode's own name, once matched online |
| external_id | text null | online record, `wikidata:Q…`; `''` = tried, no clear match; null = not tried |
| created_at, updated_at | text | |

A film is created for a media file at discovery. Files whose parsed title and year match join one
film as alternates (editions).

### groups and group_members

Franchises, directors, and custom collections share one structure. A **series** is a franchise whose
members are all episodes.

| column | type | notes |
|---|---|---|
| id | integer pk | |
| kind | text | `franchise` · `director` · `custom` |
| name | text | unique per kind (case-insensitive) |
| source | text | `nfo`, `folder`, `online`, `user` |
| external_id | text null | a series' online record; `''` = tried, no clear match; null = not tried |
| created_at | text | |

`group_members(group_id, film_id, source, position)`: primary key (group_id, film_id).
`position` orders custom collections; franchises and directors are ordered by (year, title), a
series by (season, episode). Members with source `user` are never removed by scans. A film's
directors are its `director` memberships. Groups with no members are removed, except custom ones.

### analyses

One run of one analyzer tier/version on one media file.

| column | type | notes |
|---|---|---|
| id | integer pk | |
| media_id | fk → media_files | |
| tier | text | `survey` · `deep` |
| version | integer | analyzer version for the tier (see `chiaro.analysis.pipeline.VERSIONS`; survey v1, deep v1) |
| status | text | `done` · `failed` |
| started_at, finished_at | text | |
| elapsed_s | real | |
| samples | integer | number of measured samples |
| crop | text (JSON) | `{x, y, w, h}` in source pixels |
| flags | text (JSON array) | `hdr_tonemapped`, `letterboxed`, `pillarboxed`, `monochrome`, `few_samples`, `credits_detected`, `sparse_keyframes` |
| excluded | text (JSON) | `{black_share, credits_share, credits_start, kept_samples, total_samples}` |
| hist | blob | 200 × float32: the film's share of each vocabulary cell (similarity, atlas, group palettes) |
| cell_lab | blob | 200 × 3 float32: mean OKLab color the film actually shows inside each cell |
| arc | blob | 12 × float32: brightness over normalized runtime (similarity descriptor) |
| summary_json | text | palette, 36-bin hue histogram, exclusions, duration, resolution, HDR, cut times, 48-color card strip, stills count |
| artifact_dir | text | relative to data dir |
| error | text null | |

Unique (media_id, tier, version). A newer version supersedes; older artifact folders are pruned.

### measurements

Film-level values per analysis and metric, for sorting and filtering across the collection.

| column | type | notes |
|---|---|---|
| analysis_id | fk → analyses | |
| metric | text | key from the metric registry |
| value | real | film-level value (definition per metric; usually time-weighted mean) |
| p10, p50, p90 | real | distribution of per-sample values over the film (excluding black and credits) |

Primary key (analysis_id, metric).

### jobs

| column | type | notes |
|---|---|---|
| id | integer pk | |
| kind | text | `survey` · `deep` |
| media_id | fk → media_files | |
| priority | integer | higher first; default survey 100, deep 10; "prioritize" sets 1000 |
| state | text | `queued` · `running` · `done` · `failed` · `cancelled` |
| attempts | integer | max 3 automatic attempts |
| progress | real | 0–1 |
| lease_until | text null | renewed while running |
| error | text null | |
| created_at, updated_at | text | |

At most one non-terminal job per (kind, media_id).

### settings

`settings(key text pk, value text JSON)`: `workers` (0 = automatic), `deep_auto` (default true),
`min_duration_s` (default 2400), `paused`, `rescan_minutes` (default 15), `match_online` (default
false).

## Artifact files

```text
<data>/analyses/<fingerprint>/<tier>-v<version>/
    samples.npz   # t (S,), metrics (S, 10), aux (L percentiles), hist (S, 200) f16, hue (S, 36) f16,
                  # grid (S, 4, 4) f16, keep (S,) bool, black (S,) bool, cuts (C,)
    series.npz    # 360 bins of raw sums: count, total, metric_sum (360, 10), hist_sum (360, 200),
                  # lab_sum (360, 200, 3); sums (not means) so any coarser binning is exact
    looks.json    # moods (≤ 5, with 200-bin weights) and a palette for each still
<data>/stills/<fingerprint>/
    still-00.jpg … still-11.jpg   # 960 px wide, at representative moments
    stills.json                   # [{t, file}]
    sprite.jpg, sprite.json       # 10 × 10 grid of 160 px frames for scrubbing; {cols, rows, tile_w, tile_h, times}
```

## Fixed color vocabulary (shared by all films)

200 cells = 8 lightness bands (edges 0, .18, .30, .42, .54, .66, .78, .90, 1.0 in OKLab L) ×
(1 neutral cell [C < 0.035] + 12 hue sectors of 30° × 2 chroma levels [0.035–0.09 muted, ≥ 0.09
vivid]). Cell index = band × 25 + (0 | 1 + sector × 2 + level). Each cell has a canonical display
color and a name. Cells are versioned with the analyzer (a change bumps both tiers).

## Metric registry (film-level measurements)

The registry in `src/chiaro/analysis/metrics.py` is the source; `docs/METRICS.md` is generated from
it. Values are stored in display units.

| key | name | definition (per sample, then summarized over the film) | unit |
|---|---|---|---|
| brightness | Brightness | mean OKLab L of the picture | L×100 |
| contrast | Contrast | standard deviation of L within the frame (RMS contrast) | L×100 |
| dynamic_range | Tonal range | P95 − P5 of L within the frame | L×100 |
| shadows | Shadow share | share of pixels with L < 0.30 | % |
| highlights | Highlight share | share of pixels with L > 0.80 | % |
| colorfulness | Colorfulness | Hasler–Süsstrunk M on sRGB | M |
| saturation | Saturation | mean OKLab chroma C | C×100 |
| warmth | Warmth | mean OKLab b (+ yellow/warm, − blue/cool) | b×100, signed |
| tint | Tint | mean OKLab a (+ magenta, − green) | a×100, signed |
| teal_orange | Teal & orange | share of chroma in the orange (35–85°) and teal/cyan (180–250°) hue sectors | % |
| palette_diversity | Palette diversity | normalized entropy of the film's vocabulary histogram | % |
| cut_rate (deep) | Cutting rate | detected cuts per minute of picture | /min |
| shot_length (deep) | Median shot length | median time between detected cuts | s |

Each entry also has: short text, direction text, typical range, reference scale (for similarity),
and `tier` (`survey`/`deep`). The first ten are per-sample metrics; `cut_rate` and `shot_length`
come from cut detection and are not part of the similarity descriptor.

## Computed at query time (never stored on a film)

- **Similarity and look-alikes**: from `hist`, `arc` and film-level measurements, with fixed
  reference scales (research R6).
- **Distinctiveness**: 100 minus the mean similarity to the 10 nearest films.
- **Style map**: classical MDS on the distance matrix; a show's point is the mean of its episodes.
- **Season summaries**: per season of a series, the episode count, merged palette, strips, and the
  median of each measure over the analyzed episodes.
- **Evolution shifts, eras, typical look**: from the group's films' stored values and histograms.
- **Patterns fit**: Pearson r and least-squares line of a measure on year or on another measure.

The collection cache is keyed on the catalog state and is invalidated when analyses, metadata or
sources change.

## State machines

**Job**: `queued → running → done`; `running → failed` (error stored; auto-retry → `queued` while
attempts < 3, except for unreadable media); `failed → queued` (owner retry); expired lease
`running → queued` (startup).

**Media file presence**: `present ⇄ offline` on each scan; never deleted automatically (only when
the owner forgets its source).

**Film status (derived)**: `pending` (no analysis, no job) · `queued` · `analyzing` (first
analysis running) · `survey` · `deep` · `survey+deep` (deep running over a survey result) ·
`failed` · `offline`.

**Online match** (film or series): `null` (not tried) → `''` (tried, unclear) or `wikidata:Q…`
(matched); the owner can pick another candidate or forget the match, which clears the id.

## Validation rules

- Source paths must be existing folders or video files; a path inside a watched folder is reported
  as already watched; a folder takes over the sources inside it.
- Metadata edits: year between 1878 and the current year + 2; title non-empty; group names non-empty.
- Comparison selections: 2–40 distinct films.
- Custom collection membership: unique films; position contiguous from 0.
- Settings: `workers` 0–64, `min_duration_s` 0–21600, `rescan_minutes` 1–1440.

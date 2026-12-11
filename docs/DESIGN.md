# Chiaro design

Chiaro is a local application that reads a folder of films, measures how each one *looks*, and
lets you explore one film, compare several, and see patterns across the whole collection. The
name comes from *chiaroscuro*, the play of light and dark that most of the measurements are about.

This document holds the reasoning behind the product and architecture: what we chose, what we
rejected, and why. Normative rules live in the
[constitution](../.specify/memory/constitution.md). Feature requirements, plan, research and contracts live in
[specs/001-film-visual-atlas/](../specs/001-film-visual-atlas/), and measurement definitions in
[METRICS.md](METRICS.md).

## 1. The product

### What it is for

The motivating question: *"Did the Harry Potter films really get darker when Alfonso Cuarón took
over, and by how much?"* Answering it needs four things, and they shaped the product:

1. **Every film measured the same way**, so numbers from different films and different days can be
   compared. A palette extracted separately per film cannot do this. See section 3.
2. **A unit of analysis larger than a film**: a franchise, a director, a decade, a hand-picked
   collection.
3. **Measures a person can read**, such as brightness, warmth or shadow share, each with a
   definition. A "style vector" alone would not do.
4. **Pictures next to the numbers.** A brightness drop of 47 points means more beside the frames
   that show it.

### Choices that depart from the obvious design

The obvious design is "extract a color palette per movie". Chiaro departs from it in six places:

| Obvious choice | What Chiaro does instead | Why |
|---|---|---|
| A palette is the film's visual identity | Palette is one of four views of color (palette, color over time, hue ring, scalar measures) | Two films can share a palette and still feel different: one is high-key and steady, the other dark with a bright finale |
| Analyze each film on its own | Analyze into a **fixed shared vocabulary** of 200 OKLab cells and a **normalized timeline** | Results become comparable by construction, and nothing has to be re-processed when the collection grows |
| Analyze everything thoroughly, once | **Two tiers**: a fast keyframe *survey*, then a dense *deep* pass in the background | A 500-film library is explorable in under an hour, not after days |
| The user organizes the collection | Groups are **inferred** (folder franchises, NFO sets, directors) and editable | Most collections already encode this in folder names and sidecar files |
| A dashboard of charts | A **reading experience**: definitions on every measure, plain-sentence shift callouts, caveats inline | The goal is understanding, not monitoring |
| Cloud service with a database server | **One local process** with SQLite, binding localhost only | Films are large and private; nothing needs to leave the machine |

### Views

| View | Question it answers | Key elements |
|---|---|---|
| **Library** | What is in my collection, and how does it look at a glance? | Cards (still + color strip + palette), grid or table, search, filters by status, flag and measure range; selection for Compare or Save as collection |
| **Film** | What is this film's visual identity? | Hero still + frame row; color timeline linked to measure curves (hover one, both move); palette, hue ring, measure tiles with P10–P90 spread, look-alikes, "about this analysis" |
| **Compare** (2–40 titles) | How do these films differ, and where in the story? | Timelines aligned on runtime share; frames at matched points; curves on one shared scale; dot-range per measure; palettes; similarity matrix with the closest and furthest pair |
| **Groups → Group** | How did this franchise or director's look evolve? | Film row in release order; measure across films colored by director; biggest shifts as sentences; directors' eras; the group's typical look |
| **Style map** | Which films look alike across my collection? | MDS scatter colored by film colors, decade, director or franchise; axis hints; most and least distinctive films |
| **Patterns** (`/trends`) | Do darker titles cut faster? Did brightness change over the years? | Scatter of a measure against release year or another measure, with a fit line and a one-sentence reading; colored by show, director or decade; one dot per show optional; decade bands when x is year |
| **Status** | What is Chiaro doing? | Counts, running jobs with progress, queue, failures with retry, libraries, settings |

All view state (filters, selections being compared, the chosen measure, color-by) lives in the
URL, so any view can be bookmarked or shared and reopens the same way.

### Selection as a first-class object

A selection follows you across views (stored in `localStorage`). You can pick films in the
library, from a group, or from the style map, then **Compare** them or **save them as a
collection**. Collections behave like franchises everywhere: evolution, shifts, typical look. This
makes the Harry Potter question one gesture: select the films, save, open.

## 2. Architecture

```
                     ┌───────────────────── chiaro serve (one process) ─────────────────────┐
  browser  ──HTTP──▶ │ FastAPI  /api/*  ──▶ catalog (SQLite, WAL) ◀── scanner (timer + /scan)│
  (React SPA)        │          /stills/*  ─▶ <data>/stills/…                                 │
                     │ static SPA            insights (similarity, MDS, evolution, trends)    │
                     │                                                                        │
                     │ dispatcher thread ──▶ ProcessPool (spawn) ──▶ ffmpeg ─▶ NumPy pipeline │
                     │      ▲  leases jobs          writes <data>/analyses/<fp>/<tier>-vN/    │
                     └──────┴────────────────────────────────────────────────────────────────┘
```

- **Library → catalog.** The scanner walks library folders read-only. It identifies media by a
  *content fingerprint* (size + three 64 KiB windows, so about 192 KiB is read per file), not by path, so a renamed or moved
  file keeps its results. Names are parsed from folder and file names, with NFO sidecars taking
  precedence. Your own edits take precedence over both, and rescans never overwrite them.
  Non-films (samples, extras folders, short clips) are ignored with a recorded reason.
- **Jobs.** A planner compares what exists with what should exist (each film × tier × current
  version) and enqueues the difference. Workers lease jobs; an expired lease is retried, up to 3
  attempts. Survey jobs outrank deep jobs, and **Analyze next** on a film page moves that film to the front. Stop the process at
  any time: nothing is lost except the film in progress.
- **Analysis pipeline.** FFmpeg streams scaled RGB frames to NumPy in fixed batches, so memory does
  not grow with film length. Each sample is cropped, tone-mapped if HDR, measured in OKLab and binned
  into the vocabulary. Then exclusions (black frames, credits), the film profile, the 360-bin
  series, stills and a 10×10 sprite of preview frames are written. See [METRICS.md](METRICS.md).
- **Insights** are computed at query time from compact per-film vectors (200-cell histogram, the 11
  similarity measures, 12-bin arc), loaded once and cached until the set of analyses changes. At 2,000
  films the full distance matrix is 4 M entries, well within budget.
- **Web app.** React + React Router + TanStack Query, built by Vite into
  `src/chiaro/api/static/`, so users run one command. Charts are hand-written SVG and canvas (no
  chart library). The charts are few and specific, and owning them gives full control over linked
  hover, alignment and accessibility.

### Why these technologies

| Choice | Over | Because |
|---|---|---|
| Python + NumPy | Rust/Go engine | The work is array math on decoded frames, and NumPy vectorizes it well; FFmpeg does the decoding. Readable for contributors who know color science |
| FFmpeg CLI via pipes | PyAV / OpenCV | No compiled bindings to break on new Python versions; handles every container and codec the user has |
| SQLite + files | Postgres / DuckDB | Zero administration; transactional job leases across processes; arrays live in `.npz` next to it |
| One process, spawned workers | Separate daemon + UI | One command to run; workers isolate FFmpeg/NumPy memory and crashes |
| FastAPI | Django / Flask | Typed, light, fast to test with TestClient |
| React SPA | Server templates / Electron | Interaction-heavy views; a browser tab is enough and avoids shipping a runtime |

### Extending it

- **A new measure**: add it to the registry, compute it per sample in `measure.py` (or per film in
  `profile.py`), bump the tier version, and regenerate METRICS.md. The UI picks it up from
  `/api/metrics`. Skill: `.claude/skills/add-metric`.
- **A new view**: add a route, a typed API call and, if needed, an endpoint with a contract test.
  Skill: `.claude/skills/add-view`.
- **Possible future analyzers** that fit the tier model: faces and shot scale (a third tier), camera
  motion from the deep tier's frame differences, scene segmentation from the cut list.

## 3. Comparability rules

These are the decisions that make cross-film numbers trustworthy:

- **Fixed vocabulary, fixed reference scales.** Nothing stored on a film depends on other films.
  Distinctiveness and the style map are collection-relative by definition, so they are computed
  when asked and never stored.
- **Measure the picture, not the frame.** Bars are cropped, and black frames and end credits are
  excluded. Otherwise a 2.39:1 film would look darker than its 1.85:1 sequel because of its bars,
  and a long credit roll would pull every film toward black.
- **Normalize time by runtime share**, so comparisons line up the same *story point* (the 75% mark),
  not the same minute.
- **Flag, don't hide.** When numbers are less comparable (B&W, HDR tone-mapped, too few samples),
  every comparison shows ⚠ with the reason, instead of quietly excluding the film.

### Per-film color outputs

Three outputs read the same vocabulary histograms and stay per film (they never use other films):

- **Moods** (`analysis/moods.py`): the film's 200 time bins × 200 cells matrix is factored with
  plain-NumPy NMF (NNDSVD start, multiplicative updates, K = 5). Moods under 4% of picture time are
  dropped and near-identical ones merged. Each mood has a name ("teal & charcoal"), a palette, a
  share, a weight per bin and a peak time. Stored in `looks.json` in the analysis artifact.
- **Still palettes**: each representative still gets up to 5 swatches from the kept samples around
  its time (same file).
- **Color vocabulary**: the cells of the fixed vocabulary the film uses, computed at query time.

## 4. Visual design

### Principles

- **The films supply the color; the interface stays neutral.** Chrome is greys plus one blue
  accent. Most of the color on screen is film color: stills, strips, palettes.
- **Dark by default** (films are watched in the dark, and stills read better on it), with a full
  light theme. The toggle cycles auto, light and dark; auto follows the OS.
- **Every number has a definition one hover away** (`MetricTerm`), with its unit and how to read
  "higher".
- **Explain in sentences.** Shifts and eras are written as plain sentences, and the numbers behind
  them sit next to them.

### Charts

The chart rules follow a validated data-visualization method:

- One axis per chart; never two y-scales. Measures with different units become separate charts or
  rows on a shared scale.
- Hover tooltips on every chart; the film timeline and its curves share a crosshair.
- Text always uses the text inks, never a series color. Color carries identity only beside a label
  or legend.
- Categorical color (director, franchise) uses **at most three slots plus "other"** in a fixed
  order. Slots are assigned by frequency, then name, so an entity keeps its color as filters
  change.
- Magnitude (decade on the style map, similarity matrix cells) uses a single-hue blue ramp.
- When the color would be a film's own color (Style map → Film colors, palettes), the actual colors
  are shown, with a neutral ring so dark films stay visible on a dark surface.

Categorical palette (validated with the colorblind/contrast validator, first three slots used):

| Slot | Light (on #ffffff) | Dark (on #191919) |
|---|---|---|
| 1 | `#257de0` | `#338ced` |
| 2 | `#f47230` | `#e76624` |
| 3 | `#00b894` | `#00a888` |
| other | ink-3 grey | ink-3 grey |

Validation result: all pairs pass the colorblind-separation and normal-vision checks in both
modes. Light mode carries a contrast warning for slots 2 and 3 against white. That obliges visible
labels, which every categorical chart has: director names under the evolution chart, a legend on
the style map, and the distinctive-film lists as a text alternative.

## 5. Performance

Measured on an Apple M2 (8 cores) with FFmpeg 9, the default 2 workers, and both films analyzed at
the same time:

| Workload | Wall time | Speed (× realtime, per worker) |
|---|---|---|
| Demo library (6 synthetic one-minute films), survey + deep | 12 jobs in 7 s | n/a |
| Bugonia (2025): 1h58, 1622×1080 H.264, survey | 20.6 s (1,054 keyframes) | **345×** |
| The Brutalist (2024): 3h21, 1792×1078 10-bit HEVC, survey | 46.8 s (878 keyframes) | **258×** |
| Bugonia, deep (software decode, reference frames only) | 198 s | **35.9×** |
| The Brutalist, deep (VideoToolbox, reference frames only) | 318 s | **38.0×** |

A 500-film library is surveyed in about an hour on two workers. A 3-hour HEVC film takes about
5 minutes in the deep tier.

How the deep tier gets there. Timing 5-minute segments of each film:

| 5-minute segment, × realtime | Bugonia (H.264) | The Brutalist (10-bit HEVC) |
|---|---|---|
| FFmpeg alone, software, every frame | 47 | 12 |
| FFmpeg alone, software, reference frames only | 89 | 15 |
| FFmpeg alone, VideoToolbox, every frame | 16 | 34 |
| FFmpeg alone, VideoToolbox, reference frames only | 30 | 71 |
| Measurement alone (NumPy, one thread) | 93 | 93 |

Decoding is the bottleneck, so the deep tier does three things (research.md R12):

1. The decoder skips non-reference frames (`-skip_frame noref`). At 4 samples a second the
   sampled frame moves by at most a few frames. On the same segment, the measures differed by
   less than 0.4 on a 0-100 scale.
2. Hardware decoding is used per codec, because it is not always faster: VideoToolbox is about 5×
   faster for 10-bit HEVC but 3× slower for H.264 on this machine (`media/decode.py`). If hardware
   decoding yields no frames, the file is decoded again in software.
3. Measurement runs in two threads that overlap decoding.

Sanity checks on the same films: end credits were found at the same point by both tiers (within
5 s for Bugonia, 21 s for The Brutalist). Neither file was flagged for bars (both are encoded at
their native 1.5:1 and 1.66:1 frame, without mattes). The Brutalist's long-GOP HEVC triggered
`sparse_keyframes` on the survey, and the deep result cleared it, as designed. Bugonia cuts 8.5
times a minute (median shot 4.5 s). The two films score 64/100 similarity: both are dark
(brightness around 30) and muted.

Targets from the plan: survey at least 150× realtime per worker on 1080p H.264, deep at least 25×,
collection endpoints under 300 ms at 2,000 films (not yet measured at that size).

## 6. Privacy and safety

- Binds 127.0.0.1. A non-loopback host requires `--allow-remote`, and there is no authentication,
  so only use it on trusted networks.
- Never writes into library folders. All state lives in the data directory
  (`chiaro doctor` prints it).
- No network access unless the owner asks. The one network feature is matching titles on
  Wikidata (free, no account, CC0 data): it runs when "Match titles online" is turned on, or from
  a film's Find-match button, and sends a film's title and nothing else. A TV show is matched by its name alone (the show, then
  its seasons and episodes), to give each episode its title, air year and directors. No telemetry.
  Otherwise titles, years and directors come from files, NFOs and edits.
- Static files are served only from the data directory and the bundled app; `..` and encoded
  traversal return 404.

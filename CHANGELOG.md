# Changelog

All notable changes to Chiaro. Versions follow [SemVer](https://semver.org). An entry marked
**Re-analysis required** bumps an analysis tier version: existing films are queued again
automatically.

## [Unreleased]

## [0.0.1] - 2026-12-11

First release.

### Added

#### Library and adding films

- Add folders (watched for new films), single films, or both, from one **Add films…** button: an
  in-app browser that ticks folders and files, a system dialog (macOS; zenity or kdialog on
  Linux), or a pasted path. The same from the command line with `chiaro library add PATH...`.
  Films can live anywhere: several folders, external drives, a NAS. The disk-browsing endpoints
  are off when serving with `--allow-remote`.
- Content fingerprints identify files, so a moved or renamed film keeps its analysis. An
  unplugged drive or deleted file leaves the film in the library as offline, with its results.
  **Remove** stops watching a source and keeps its films; **Remove and forget** (`--forget`)
  deletes them and their analyses.
- A review after adding: each file with the title, year and director read from it and where each
  came from (file name, folder, NFO sidecar, Wikidata, you), with *Find match*, *Edit* and
  **Leave out** for files that are not films. Left-out files stay out on rescans.
- Titles and years parsed from folder and file names. Kodi/Jellyfin-style `.nfo` sidecars add
  directors and collections. Your own edits win over both and survive rescans.
- Franchise groups from collection folders and NFO sets, director groups, and your own
  collections saved from any selection of films.
- TV episodes (`S01E02`, `1x02`) are recognized, titled "Show S01E02", never ignored as short, and
  grouped by show.
- Ignore rules for samples, trailers, extras folders and videos shorter than 40 minutes
  (configurable). Each source lists what it ignored and why, with **Include**. Picking an ignored
  video by hand includes it.
- The library shows films and series apart: a series is one card with a band per episode.
  Search, a *Filters* panel (status, flags, measure ranges), grid or table, and a selection that
  follows you across views.
- Optional title matching on Wikidata (*Match titles online* in Status, or *Find match* on a
  film): standard title, original title, year and directors. Only titles are sent; it is off by
  default. A whole series is matched by its show record, then each episode's title, air year and
  directors.

#### Analysis and measurements

- Two analysis tiers in background worker processes: a keyframe *survey* that makes every film
  explorable quickly, and a dense *deep* pass (4 samples a second) with shot detection. Jobs are
  leased, resumable and retried, and survey jobs run before deep jobs. **Analyze next** moves a
  film to the front.
- Measurements in OKLab against a fixed 200-cell color vocabulary, so any two films are
  comparable, even when analyzed months apart. 13 defined measures, each with a unit and a
  reading ([docs/METRICS.md](docs/METRICS.md)): brightness, contrast, tonal range, shadow share,
  highlight share, colorfulness, saturation, warmth, tint, teal and orange, palette diversity,
  cutting rate and median shot length.
- Letterbox and pillarbox cropping, HDR tone mapping, and exclusion of black frames and end
  credits, with caveat flags (`hdr_tonemapped`, `monochrome`, `few_samples`, `letterboxed`,
  `pillarboxed`, `credits_detected`, `sparse_keyframes`) shown wherever numbers are compared.
- Per-film color moods: the palettes a film keeps coming back to, each with a frame, its share of
  the picture, a sparkline and where it is strongest. Found per film, with no other film involved.
- Hardware decoding for HEVC, VP9, AV1 and ProRes on macOS with a software fallback, and a
  reference-frames-only decode in the deep tier. `CHIARO_HWACCEL` chooses the decoder
  (`auto`, `off`, or an FFmpeg hwaccel name).

#### Film page

- Hero frame and a strip of representative frames, each with its own palette.
- A color timeline from first frame to last, linked to curves for every measure, with credits
  shaded and a mood track.
- Shot pacing on the timeline, with sentences about it ("Cutting is quickest around 20:03…").
- Palette, hue ring, the film's color vocabulary (the named colors it uses out of the fixed 200),
  and measure tiles with a P10 to P90 spread.
- Look-alikes, distinctiveness, and where the title, year and director came from.
- An *About this analysis* section: tier, decoder, flags and sample counts.

#### Compare

- Compare 2 to 40 titles aligned on the share of runtime, so the 75% mark of a short film lines up
  with the 75% mark of a long one. Color timelines, frames at matched points, curves on one shared
  scale, a dot-range per measure, palettes, and a similarity matrix with the closest and furthest
  pair.
- Runtime curves overlay smoothed lines on one axis: up to three films in color, more as grey
  lines around a dashed median with hover to pick them out. *Rows* keeps one chart per film.
  Highlighted lines stay in the link (`hl=`).
- Add a whole show or season from the picker, use *Compare all episodes*, a season's *Compare*, or
  ticked seasons on the series page. Episodes from several seasons draw one median line per
  season (*Lines: Each film | By season*).

#### Groups and series

- Groups list franchises, directors, collections and series. A group page shows its films in
  release order, a measure across films colored by director, the biggest shifts as plain
  sentences ("Part Three is darker than Part Two: brightness 77 → 31"), directors' eras, and the
  group's typical look.
- Series drill down by season: `/groups/{id}` lists seasons (bands, palette, a season-to-season
  chart), `?season=N` shows that season's episodes, and one chart can plot every episode across
  seasons with dividers at each season. Episode pages link back as *Show › Season › Episode*, and
  the `S01E02` code stays visible where titles are cut short.
- Series pages offer *Find match* and *Unmatch* for the show's Wikidata record.

#### Style map and patterns

- Style map: one dot per title (a series is one ringed dot, its episodes averaged; click it or
  tick *Show episodes* to see them), colored by film colors, decade, director or franchise. Labels
  avoid each other, the nearest look-alikes show on hover, with zoom and pan, the meaning of each
  axis written on the map, and a *How to read it* box. The most distinctive and most typical
  titles are listed beside it.
- Patterns (`/trends`): plot a measure against release year or another measure, colored by show,
  director or decade, one dot per episode or per show, with a fit line and a sentence on how
  strong the link is, and decade bands when the x-axis is year.

#### Sharing

- Every card is drawn in your browser and nothing is uploaded: post (1080×1350), story
  (1080×1920) or wide, in dark or light. Download, copy, or share where the browser allows.
- Cards: a film's palette (title, year, director, a frame, colors with hex codes sized by share,
  and the color strip), a film in numbers (ranks within your library, shadow share, shot count),
  personality, barcode, frames, a palette wheel, a series or group, and a comparison.
- Chart cards: a film's *Measurements*, *Shot pacing* and *Color across the film*; a comparison's
  *Over the runtime* and *Measurements on a shared scale*; a group's *Film by film* or *Episode by
  episode*; a series' *Season by season*; a Patterns plot; *My library in numbers*. Each chart
  panel has its own Share.
- Tick several cards (and sizes) in any share dialog, then download them as one numbered `.zip`
  or copy them as one stitched image.
- Each film's palette card also has its own page, `/films/{id}/card?format=&theme=`.

#### Command line and setup

- `make` installs what is missing, builds the web app if it changed, and opens the dashboard.
  Also `make demo` (a synthetic library), `make dev` (hot reload), `make check`, `make dist` and
  `make help`.
- `chiaro` without a subcommand starts the dashboard. Starting it a second time opens the running
  instance instead of failing on the busy port.
- Commands: `serve`, `library add|list|remove`, `scan`, `analyze`, `status`, `metrics`, `doctor`.
  `--data-dir` and `CHIARO_DATA_DIR` choose where data lives.
- A demo library generator (`scripts/make_demo_library.py`), a metric-doc generator with a drift
  test (`scripts/gen_metrics_doc.py`), and a README asset generator (`make readme-assets`).
- Dark and light themes; the toggle cycles auto, light and dark.

#### Privacy and data

- Binds 127.0.0.1. A non-loopback host needs `--allow-remote`; there is no authentication, so use
  it only on trusted networks.
- Library folders are only read. The catalog, analyses and stills live in one data folder, which
  the Status page shows with its size, what takes the space, a Copy button and *Show in Finder*.
- No network calls at runtime other than the opt-in Wikidata matching, which sends titles only.
  No telemetry.

### Known limitations

- Palettes are weighted by picture area, so dark, muted films get mostly neutral swatches (black,
  charcoal, grey). The hue ring and colorfulness carry their color character.

[Unreleased]: https://github.com/AlirezaHanifi/chiaro/compare/v0.0.1...HEAD
[0.0.1]: https://github.com/AlirezaHanifi/chiaro/releases/tag/v0.0.1

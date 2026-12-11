# Implementation Plan: Film Visual Atlas

**Branch**: `001-film-visual-atlas` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/001-film-visual-atlas/spec.md`

## Summary

Chiaro is a local web application: one Python process scans library sources, runs a persistent
analysis queue in worker processes, stores results in SQLite plus per-film artifact files, and
serves a JSON API and a React dashboard. The core technical idea is **comparable by
construction**. Every frame is measured in OKLab and binned into a **fixed 200-color vocabulary**
(lightness × hue × chroma cells defined once, not learned from data). Each film is also summarized
along **normalized runtime** (360 bins). So any two films, analyzed months apart, can be compared,
aligned, and embedded without re-processing. Analysis is **two-tier**: a keyframe-only *survey*
(seconds to a minute per film) makes the whole collection explorable quickly. A dense *deep* pass
later adds shot detection and refines every measurement. Insight features (look-alikes,
distinctiveness, style map, franchise and season evolution with shift callouts, Patterns, season
summaries) are computed at query time from compact per-film descriptors and stored per-film values.

The edges are built for effortless use: a Makefile with file-stamp dependencies takes a clone to a
running dashboard, folders and films are chosen in the app through the system dialog or an in-app
browser, and every chart can leave the app as a card drawn in the browser.

## Technical Context

**Language/Version**: Python 3.13 (engine, API, CLI; 3.12+ supported); TypeScript 7 (web app)

**Primary Dependencies**: FastAPI + Uvicorn (HTTP), NumPy (all numerics), Pillow (sprite sheets),
platformdirs (data directory); React 19 + React Router + TanStack Query, built with Vite. External
binaries: FFmpeg/FFprobe. Optional system tools: `osascript` (macOS), `zenity` or `kdialog`
(Linux) for the native folder and file dialog. GNU Make wraps setup.

**Storage**: SQLite (WAL, foreign keys, numbered SQL migrations) at `<data>/chiaro.db`; per-analysis
artifacts in `<data>/analyses/<media-fingerprint>/<tier>-v<version>/` (`series.npz`, `samples.npz`,
`looks.json`), stills in `<data>/stills/<fingerprint>/` (JPEG + sprite).

**Testing**: pytest (unit, integration with FFmpeg-generated synthetic films, API contract tests via
FastAPI TestClient, recorded Wikidata answers for matching), ruff; Vitest for web utilities,
`tsc --noEmit`, Vite build; browser check.

**Target Platform**: macOS and Linux desktops/laptops (Windows untested); modern evergreen browser.

**Project Type**: local web application (Python backend + SPA frontend), single process.

**Performance Goals**: survey ≥ 150× realtime per worker on 1080p H.264 (keyframe decode);
deep ≥ 25× realtime per worker; collection endpoints < 300 ms for 2,000 films; library scan
≥ 100 files/s on local disk (excluding first-time probing); repeated `make` < 3 s.

**Constraints**: offline except opt-in Wikidata title matching; never write into library folders;
memory per worker < 500 MB independent of film length; localhost-only server by default.

**Scale/Scope**: up to ~2,000 films and ~5,000 media files; 8 views plus a card page; about 50 API
endpoints.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design (below).*

| Principle | How this plan complies | Status |
|---|---|---|
| I. Local-first, read-only media | All decoding local via FFmpeg; data dir is separate; scanner opens files read-only; server binds 127.0.0.1; the folder endpoints list names and count files only and are off when serving remotely; the only network code is opt-in Wikidata matching that sends titles; cards are drawn in the browser and never uploaded. | PASS |
| II. Defined, versioned measurements | `chiaro.analysis.metrics.REGISTRY` declares every metric with definition, unit, range, direction; `analyses` rows store tier + version; `/api/metrics` feeds UI tooltips and glossary. | PASS |
| III. Comparable by construction | Fixed OKLab vocabulary, normalized-runtime series, fixed reference scales for similarity (no collection z-scores in stored data); bars cropped before measuring; black/credits excluded from summaries; HDR tone-mapped (approximate) and flagged; season summaries, Patterns fits, and the style map are computed at query time. | PASS |
| IV. Incremental, idempotent, resumable | Fingerprint-keyed media identity; jobs table with leases; planner enqueues only missing/stale analyses; survey → deep; Make targets rebuild from file stamps. | PASS |
| V. Collection-scale | Streaming decode with fixed batches; grid reads cached `summary_json`; series served per view at requested resolution; similarity/atlas use 222-dim descriptors (200 + 10 + 12); folder listing is capped. | PASS |
| VI. Ground truth | Synthetic-film fixtures with known colors, bars, cuts, brightness, episodes; contract tests per endpoint; fit-math and zip tests in Vitest. | PASS |
| VII. Simplicity | 5 runtime Python deps, 4 runtime JS deps; Make instead of a launcher script; native dialogs through OS tools instead of a desktop shell; a small zip writer instead of a library; registries only where two implementations exist (survey/deep analyzers, metadata sources). | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/001-film-visual-atlas/
├── spec.md
├── plan.md              # this file
├── research.md          # Phase 0: decisions and alternatives
├── data-model.md        # Phase 1: entities, tables, state machines
├── quickstart.md        # Phase 1: runnable validation guide
├── contracts/
│   ├── http-api.md      # HTTP API contract (endpoints, payloads, errors)
│   └── cli.md           # CLI contract
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
Makefile                   # run (default), demo, dev, check, test, lint, format, doctor, clean
src/chiaro/
├── cli.py                 # `chiaro serve | library | scan | analyze | status | metrics | doctor`
├── settings.py            # data dir, owner settings (settings table)
├── db/                    # connection, migrations runner, migrations/0001_initial.sql
├── catalog/               # libraries (sources), films, groups, metadata precedence, queries, online matching
├── library/               # discovery, fingerprint, naming, sidecar (NFO), scanner
├── media/                 # ffprobe, frame streaming, bars, HDR tone map, stills, sprite
├── color/                 # OKLab, fixed vocabulary, color names
├── analysis/              # metric registry, measurement, cuts, exclusions, profile, moods, pipeline
├── insights/              # collection vectors, similarity, atlas (MDS), evolution shifts
├── jobs/                  # queue (SQLite leases), planner, dispatcher + worker processes
└── api/                   # FastAPI app, routes/*, static web assets

tests/
├── conftest.py, synth.py, demo.py   # synthetic film factory (FFmpeg lavfi), temp data dirs
├── unit/                  # color, vocabulary, naming, nfo, cli, evolution, insights, moods, online
├── integration/           # scan → analyze → results on synthetic films; resume; rename; deep tier
└── contract/              # HTTP API contract tests, one module per API area

web/
├── src/
│   ├── api.ts             # typed client + response types
│   ├── components/        # ColorTimeline, Palette, DotRange, SeriesChart, FolderBrowser, AddFilms, ShareDialog, SeasonsView, …
│   ├── lib/               # scales, formatting, color utils, URL filters, share cards, zip, patterns (+ *.test.ts)
│   └── routes/            # Library, Film, Compare, Groups, Group, Atlas, Trends (Patterns), Status, Card
└── scripts/copy-build.mjs # copies the build into src/chiaro/api/static
```

**Structure Decision**: a single repository with a Python package (`src/chiaro`) and a web app
(`web/`). The built web app is copied into `src/chiaro/api/static/` so `chiaro serve` is the only
thing a user runs. The backend is split by responsibility (catalog vs analysis vs insights), not by
technical layer, so a new analyzer or insight touches one package.

## Design

- **Makefile**: the default goal is `run`, which depends on `prerequisites`, `.venv/.synced` (from
  `uv.lock`) and `src/chiaro/api/static/index.html` (from `web/src/**` and
  `node_modules/.installed`, which comes from `package-lock.json`). Other targets: `demo`, `dev` (API
  plus Vite with hot reload), `check`, `test`, `lint`, `format`, `doctor`, `clean`,
  `readme-assets`.
- **CLI**: `serve` is the default subcommand. Before binding, `serve` checks the port: if another
  Chiaro answers `/api/health` with the same data dir, it opens the browser and exits 0. Otherwise
  it exits 2 with a hint. A missing FFmpeg is a warning, so the dashboard still opens and its Status
  page explains the problem.
- **Sources**: a source is a folder or one video file (`libraries.kind`). Folders absorb sources
  inside them; removing a source disables it and marks its files offline; `forget` deletes.
  Fingerprints reconnect moved files. Ignore rules are re-evaluated on every scan, with
  `force_include` (1 include, -1 exclude) as the owner's override.
- **Folder endpoints**: `GET /api/folders` and `POST /api/folders/pick`. `/api/health` reports
  `folders: {browse, dialog}` so the UI shows only what works. `create_app(browse_folders=…)` is
  false when `serve` binds a non-loopback host.
- **Online matching**: `catalog/online.py` searches Wikidata for films and series, scores
  candidates, applies a candidate with source `online`, and runs a background matcher after scans
  when the setting is on. Series matching reads seasons and episodes from the show's item.
- **Seasons**: `GET /api/groups/{id}/seasons` and `?season=` on evolution compute from stored
  per-film values at query time.
- **Patterns**: `GET /api/trends` takes the measure and an x (year or a measure) and returns the
  points, decade bands (year only), and a Pearson fit.
- **Web**: `AddFilms` (**Add films…**) opens `FolderBrowser`, where folders and films are ticked or
  a path is typed, with a **System dialog…** button where the computer has one; a review lists what
  was found. Share cards live in `web/src/lib/*Cards.ts`, drawn on canvas through `drawFit`; the
  zip writer is `lib/zip.ts`; `ShareDialog` holds the multi-select UI.

## Phase 0 and Phase 1 outputs

- [research.md](research.md): sampling strategy, color space and vocabulary, exclusions, similarity,
  embedding, storage, job execution, metadata sources, HDR, frontend stack, folder choosing, startup,
  online matching, sharing.
- [data-model.md](data-model.md): tables, artifact files, state machines, validation rules.
- [contracts/http-api.md](contracts/http-api.md), [contracts/cli.md](contracts/cli.md).
- [quickstart.md](quickstart.md): end-to-end validation scenarios.

## Constitution Check (post-design)

Re-evaluated after writing the data model and contracts: no violations. Notable decisions:
distinctiveness, the style map, season summaries and Patterns fits are collection-relative *by
definition*. They are computed at query time and never stored on a film, so Principle III ("adding
a film must not change any other film's stored results") holds. Similarity uses fixed reference
scales from the metric registry, not collection statistics, so pairwise similarity is stable as the
collection grows.

## Complexity Tracking

| Item | Why needed | Simpler alternative rejected because |
|---|---|---|
| Separate worker processes (multiprocessing) | NumPy + FFmpeg pipes saturate a core per film; analysis must not block the API | Threads: GIL-bound NumPy reductions and a blocked event loop; separate daemon: two commands to run |
| Node toolchain for the web app | Interactive, chart-heavy views with shared state and routing | Server-rendered templates: hover-rich charts and URL state become ad-hoc JS anyway |
| Approximate HDR tone mapping in NumPy | HDR files otherwise produce meaningless measurements | Requiring an FFmpeg built with zscale/libplacebo: many installs lack it |
| Wikidata client in the standard library (`urllib`) | Standard titles, years and directors for messy file names, and series metadata | A metadata SDK or API key service: new dependency, account, and more data sent |
| Hand-written zip writer in the browser (`lib/zip.ts`) | Several share cards in one download | A zip library: a new runtime dependency for ~100 lines (PNG is already compressed, so store only) |
| Optional OS dialogs (`osascript`, `zenity`, `kdialog`) | A web page cannot learn absolute paths | A desktop wrapper (Tauri, Electron): much more machinery for one dialog |

<!--
Sync Impact Report
- Version change: (template) → 1.0.0
- Principles defined: I. Local-First and Read-Only Media; II. Defined, Versioned, Explainable
  Measurements; III. Comparable by Construction; IV. Incremental, Idempotent, Resumable;
  V. Collection-Scale by Design; VI. Verified Against Ground Truth; VII. Deliberate Simplicity
- Added sections: Technology and Data Constraints; Development Workflow and Quality Gates
- Removed sections: none
- Templates: no edits required.
- Deferred TODOs: none
-->

# Chiaro Constitution

Chiaro is a local, single-user visual intelligence platform for a personal film collection. It
discovers films on disk, measures their visual characteristics, and lets the owner explore and
compare them individually and as groups (franchises, directors, eras, custom sets).

## Core Principles

### I. Local-First and Read-Only Media

- All decoding and analysis MUST run on the owner's machine. Media bytes and extracted frames
  MUST NOT be sent to any network service.
- Chiaro MUST NOT create, modify, rename, or delete anything inside a library directory. All state
  lives in Chiaro's own data directory.
- The application MUST be fully functional offline. Any network feature (e.g. metadata
  enrichment) MUST be opt-in, configured explicitly by the owner, and MUST send only the minimum
  needed (title and year), never paths or media. The only such feature is Wikidata title
  matching.
- The HTTP server MUST bind to localhost by default.

Rationale: a movie collection is private, often large, and often on external or read-only drives.

### II. Defined, Versioned, Explainable Measurements

- Every metric MUST be declared once in the metric registry with: key, human name, plain-language
  definition, unit, expected range, direction ("higher means…"), and the analyzer that produces it.
- Every stored result MUST record the analyzer name and version that produced it. Changing how a
  value is computed MUST bump that analyzer's version, which marks older results stale.
- The UI MUST expose the definition of any number it shows (tooltip or glossary). No unexplained
  scores.
- Claims the product makes ("darker", "warmer", "most distinctive") MUST be derived from named
  metrics, and SHOULD show the spread (e.g. P10–P90), not just a mean.

Rationale: the product's value is trustworthy comparison; numbers without definitions are noise.

### III. Comparable by Construction

- Cross-film comparisons MUST use collection-independent representations: a fixed perceptual color
  vocabulary in OKLab (not per-film or per-collection clustering), normalized runtime for temporal
  alignment, and metrics computed in a perceptual space.
- Analysis MUST exclude picture content that is not the film's image (letterbox/pillarbox bars)
  and MUST identify non-representative spans (black frames, end credits) so aggregates can
  exclude them.
- Sources that cannot be compared fairly (e.g. HDR transfer without tone mapping, extremely short
  files) MUST be flagged on the film and in every comparison that includes them; they MUST NOT be
  silently mixed with SDR results.
- Adding a film to the collection MUST NOT change any other film's stored results.

Rationale: comparison across a growing collection is the core use case; it breaks if the yardstick
moves whenever the collection changes.

### IV. Incremental, Idempotent, Resumable

- Analysis results MUST be keyed by a content fingerprint of the media file plus analyzer version.
  Moving or renaming a file MUST NOT trigger re-analysis.
- Re-running a scan or analysis on unchanged inputs MUST be a no-op.
- Work MUST be persisted as jobs; a crash or shutdown MUST lose at most the in-flight film, and
  work MUST resume automatically on the next start.
- Fidelity is progressive: a fast survey tier MUST make a film explorable before the slower deep
  tier completes, and the UI MUST state which tier a result comes from.

Rationale: collections hold hundreds of films and analysis takes minutes per film.

### V. Collection-Scale by Design

- Per-film analysis MUST stream frames with memory bounded independently of film length.
- Collection views (library grid, comparisons, atlas) MUST read precomputed per-film summaries, not
  per-frame data. The design target is 2,000 films with collection API responses under 300 ms on a
  laptop.
- Payloads sent to the browser MUST be sized for the view (summaries for grids, full timelines only
  for detail and compare views).

Rationale: the dashboard must stay fast as the collection grows.

### VI. Verified Against Ground Truth

- Every analyzer MUST have automated tests that run it on synthetic video with known answers
  (generated with FFmpeg's test sources): known colors, known cut times, known bars, known
  brightness.
- Every API endpoint MUST have a contract test against the documented schema.
- A change to a metric MUST be checked on at least one real film before merging, and the change
  noted in the changelog with the version bump.
- User-facing UI changes MUST be verified in a running browser, not only by type checks.

Rationale: visual metrics fail silently; ground truth is the only defense.

### VII. Deliberate Simplicity

- Prefer the standard library, NumPy, and hand-written focused code over large frameworks. Each
  new runtime dependency MUST be justified in the plan's Complexity Tracking table.
- One process serves the API, the web app, and background workers; one command starts it.
- Extension points (analyzers, metadata providers, views) MUST be explicit registries with small
  interfaces, introduced when a second implementation exists or is specified.

Rationale: a personal tool must be easy to install, run, and maintain for years.

## Technology and Data Constraints

- Engine and API: Python 3.12+, NumPy, FastAPI/Uvicorn. FFmpeg/FFprobe (external binaries) is the
  only decoder.
- Catalog and results: one SQLite database (WAL mode) with forward-only, numbered migrations.
  Large per-film arrays and still frames live as files in the data directory, referenced from
  SQLite.
- Web app: TypeScript, React, Vite; built assets are served by the Python process. Charts are
  hand-built SVG/Canvas components that follow the project's chart guidelines (one axis per chart,
  no rainbow scales for magnitudes, definitions on hover).
- Supported inputs: any container/codec FFmpeg decodes. SDR BT.709 is the reference; other color
  primaries and transfers are converted or flagged per Principle III.

## Development Workflow and Quality Gates

- Features follow Spec Kit: `/speckit-specify` → (`/speckit-clarify`) → `/speckit-plan` →
  `/speckit-tasks` → (`/speckit-analyze`) → `/speckit-implement`. Specs live in `specs/NNN-name/`.
- Each plan MUST include a Constitution Check against this document and justify any violation in
  Complexity Tracking.
- Gates before a change is considered done: `ruff check`, `pytest`, `npm run typecheck`,
  `npm test`, `npm run build`, plus a browser check for UI changes.
- Documentation is part of the change: `AGENTS.md` (how to work here), `docs/DESIGN.md` (why it is
  built this way), and the metric registry stay consistent with the code.

## Governance

- This constitution supersedes other practices in this repository. Plans, reviews, and agent work
  MUST check compliance.
- Amendments are made by editing this file in a dedicated change that states the rationale,
  bumps the version (MAJOR: principle removed or redefined; MINOR: principle or section added or
  materially expanded; PATCH: clarification), and updates dependent docs in the same change.
- Runtime development guidance for humans and agents lives in `AGENTS.md`.

**Version**: 1.0.0 | **Ratified**: 2026-12-11 | **Last Amended**: 2026-12-11

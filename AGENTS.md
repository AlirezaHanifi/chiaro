# AGENTS.md

Guide for coding agents (and people) working on Chiaro. Read this first, then the
[constitution](.specify/memory/constitution.md). When they disagree, the constitution wins.
Update this file in the same change as anything it describes.

## What this is

A local web app that scans film folders, measures each film's look (color, light, cutting) with
FFmpeg + NumPy, and serves a React dashboard for exploring, comparing and finding patterns.
Product and architecture reasoning: [docs/DESIGN.md](docs/DESIGN.md). Measurement definitions:
[docs/METRICS.md](docs/METRICS.md).

## Commands

```bash
make                                     # setup (uv sync, npm ci, web build) only if stale, then serve
make demo                                # synthetic library in .demo/, analyzed in the background
make dev                                 # API on :8765 + Vite with hot reload on :5173
make check                               # lint + format check + pytest + vitest + typecheck + build
make dist                                # web build, then dist/*.whl and dist/*.tar.gz
make version V=x.y.z                     # set the version in every place that holds it
make help                                # all targets

uv run pytest tests/unit                 # fast tests only
uv run pytest -k folders                 # one area
uv run python scripts/gen_metrics_doc.py # after changing the metric registry
uv run python scripts/check_release.py [vX.Y.Z]   # versions agree + CHANGELOG has the section
make readme-assets [CATALOG=dir]         # re-render docs/assets (needs Chrome); CATALOG uses a copy of a real catalog
CHIARO_HWACCEL=off uv run chiaro         # force software decoding (also: auto, videotoolbox, cuda, vaapi)
```

The Makefile only wraps `uv run …` and `npm --prefix web …`, so the underlying commands work too.
Use a throwaway data dir while developing (`make DATA=/tmp/x`, `--data-dir` or
`CHIARO_DATA_DIR`), never your real one. Server changes need a restart, because `chiaro serve` has
no reload. Web changes are picked up by `make dev`, or by the next `make` (it rebuilds when
`web/src` changes). Requirements: uv (Python 3.12+, `.python-version` pins 3.13), FFmpeg, and
Node 22.22+ for the web toolchain.

## Layout

```
src/chiaro/
  cli.py, settings.py          entry point, data dir, owner settings (settings table)
  db/                          connection (WAL), forward-only migrations in db/migrations/*.sql
  library/                     discovery, fingerprint, name parsing, NFO sidecars, scanner
  catalog/                     libraries, films, groups, metadata precedence, list queries
  media/                       ffprobe, frame streaming, bars, HDR tone map, stills/sprite
  color/                       OKLab conversions, the fixed 200-cell vocabulary and color names
  analysis/                    metric REGISTRY, per-sample measure, exclusions, cuts, profile, moods, pipeline
  jobs/                        SQLite queue with leases, planner, runner (dispatcher + process pool)
  insights/                    collection vectors, similarity, atlas (style map MDS, trends), evolution
  api/                         FastAPI app, routes/*, static/ (built web app, git-ignored)
web/src/
  api.ts                       typed client and every response type (mirror of contracts/http-api.md)
  components/                  charts and building blocks (ColorTimeline, SeriesChart, DotRange, …)
  lib/                         scales, formatting, colors, URL filters, share cards, smoothing (+ *.test.ts)
  routes/                      one file per view
tests/
  synth.py, demo.py            FFmpeg-generated films with known ground truth
  unit/ integration/ contract/ (contract = one test module per API area)
scripts/                       demo library, metrics doc, README assets, release check, set_version,
                               setup_branches.sh (one-time GitHub branch protection)
specs/001-film-visual-atlas/   Spec Kit feature: spec, plan, research, data-model, contracts, tasks
docs/                          DESIGN.md, METRICS.md, assets/ (README images)
.github/                       CI (ci.yml), release (release.yml), dependabot, pull request template
.claude/skills/                project skills (see below) + Spec Kit commands
```

## Rules that matter most

1. **Library folders are read-only.** Never write, rename or create anything next to a user's
   films. All state goes in the data dir.
2. **Comparable by construction.** Nothing stored on a film may depend on other films. Use fixed
   constants (vocabulary, reference scales), never collection statistics. Collection-relative
   results (distinctiveness, style map) are computed at query time.
3. **Every measure is defined in `analysis/metrics.py` REGISTRY** with a definition, unit and
   direction. The UI reads definitions from `/api/metrics`, so never hard-code them in the UI.
4. **Bump `VERSIONS[tier]` in `analysis/pipeline.py`** when a change alters a stored number's
   meaning, and say so in CHANGELOG.md. Changing the vocabulary also bumps
   `VOCABULARY_VERSION`.
5. **Test against ground truth.** Analysis changes need a synthetic-film test (`tests/synth.py`)
   that knows the right answer. API changes need a contract test, plus an update to
   `contracts/http-api.md` and `web/src/api.ts`.
6. **Bind localhost.** No network calls at runtime except opt-in Wikidata matching (`catalog/online.py`, titles only), and no new runtime dependency without a reason
   recorded in `research.md`.
7. **Charts:** one y-axis, hover tooltip, legend for 2+ series, text in ink colors, at most 3
   categorical slots + "other" (`lib/color.ts`). See DESIGN.md §4.

## Workflow: Spec Kit

New features follow spec-driven development with [GitHub Spec Kit](https://github.com/github/spec-kit).
The commands are installed as skills in `.claude/skills/speckit-*`:

1. `/speckit-specify <what and why>`: creates `specs/NNN-name/spec.md` (user stories, requirements,
   success criteria; no implementation detail).
2. `/speckit-clarify`: resolves ambiguities before planning.
3. `/speckit-plan`: `plan.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`.
   Must pass the constitution check.
4. `/speckit-tasks`: `tasks.md`, ordered and grouped by user story.
5. `/speckit-analyze`: cross-checks spec, plan and tasks for gaps and contradictions.
6. `/speckit-implement`: works through the tasks; mark each `[X]` when it is really done
   (tests pass).

Two helpers: `/speckit-checklist <focus>` writes a requirements-quality checklist (for example
`checklists/requirements.md`), and `/speckit-converge` compares the code with the spec and appends
any unbuilt work to `tasks.md`.

Everything lives in the one feature, `specs/001-film-visual-atlas/`; extend its spec, plan and
tasks rather than starting a new directory, unless the change is a separate feature.

Small fixes don't need a spec, but they still update the affected contract and docs.
Amending the constitution uses `/speckit-constitution`, with a version bump and a sync report.

## Project skills

| Skill | Use when |
|---|---|
| `add-metric` | adding or changing a measurement end to end |
| `add-view` | adding a dashboard view or a chart to one |
| `analyze-real-film` | checking analysis behavior on actual films (calibration, regressions, performance) |
| `release-check` | before tagging a release (includes the tagging steps) or handing work over for review |

## Branches and releases

`dev` is the default branch and `prod` holds what has been released; both are protected. Work on
a `type/short-description` branch from `dev`, open a pull request into `dev` titled as a
Conventional Commit (`feat(scope): …`, `fix: …`), and squash-merge it when CI passes. A release is
a pull request from `dev` into `prod` (merge commit), then a tag `vX.Y.Z` on `prod`, then `prod`
merged back into `dev`; CI builds the wheel and source archive and publishes a GitHub Release. Only `dev` and `hotfix/*` may be merged
into `prod`. Steps are in [RELEASING.md](RELEASING.md). Keep CHANGELOG.md's `## [Unreleased]`
section current as you work.

## Conventions

- Python: ruff (line length 110), type hints on public functions, NumPy vectorized over frames, no
  pandas. SQL lives near the code that uses it, in plain `sqlite3`.
- TypeScript: strict mode with `noUncheckedIndexedAccess`; API types only in `api.ts`; React Query
  key = the API path; view state in the URL (`useSearchParams`).
- CSS: tokens and classes in `web/src/theme.css`; both themes must work. Check light mode when you
  touch colors.
- Copy: sentence case; explain measures in words people use ("darker", "warmer"), with units
  after values.

## Gotchas

- Integration and contract tests generate videos with FFmpeg. The session fixtures in
  `tests/conftest.py` build the demo library once (about 20 s).
- `TEST_SETTINGS.min_duration_s = 10`. Real defaults ignore anything shorter than 40 minutes, so
  demo films need `--data-dir` on the demo script (or a settings change).
- The insights cache (`insights/collection.py`) is keyed on the catalog state. Tests that edit
  analyses directly must change that state, not just files.
- `src/chiaro/api/static/` is build output (git-ignored, except `.gitkeep`). Run the web build
  before judging the served UI.
- FFmpeg 9 removed `-vsync`; use `-fps_mode`.

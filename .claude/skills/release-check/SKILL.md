---
name: release-check
description: Full pre-release and pre-review verification of Chiaro: lint, Python and web tests, typecheck, build, docs and contract drift, Spec Kit task status, a demo-library smoke test in the browser, the changelog and version, and the tagging steps. Use before tagging a version, before handing a branch over for review, or when asked "is this ready?".
---

# Release check

Run everything; report each step as pass or fail with the failing output. Do not fix silently
while reporting a pass. Do not commit, tag or push unless the user asks.

## 1. Static checks and tests

```bash
make check     # ruff, format check, pytest (incl. docs drift), vitest, typecheck, web build
make doctor
```

Then confirm the first run still works end to end: `make clean && make demo` must open a dashboard
whose six films finish analyzing with no other command
(`specs/001-film-visual-atlas/quickstart.md`).

## 2. Drift between code and documents

- `specs/001-film-visual-atlas/contracts/http-api.md` vs `src/chiaro/api/routes/*` vs `web/src/api.ts`: every
  endpoint and field exists in all three, with the same names.
- `specs/001-film-visual-atlas/contracts/cli.md` vs `uv run chiaro --help` (and each subcommand's `--help`).
- `specs/001-film-visual-atlas/tasks.md`: only finished tasks are `[X]`; open tasks are either
  listed under "Known limitations" in the CHANGELOG or deliberately deferred.
- `docs/METRICS.md` table is generated (the test covers it). Check that the prose about
  exclusions, flags and similarity still matches the constants in code.
- `AGENTS.md` and `README.md`: commands, layout, view names, limits (such as the Compare maximum
  in `web/src/lib/episodes.ts` and `api/routes/compare.py`) and requirements match the code.
- If a tier's measurements changed meaning, `VERSIONS` in `analysis/pipeline.py` was bumped.

## 3. Smoke test

```bash
S=$(mktemp -d)
uv run python scripts/make_demo_library.py "$S/demo" --data-dir "$S/data"
uv run chiaro --data-dir "$S/data" library add "$S/demo"
uv run chiaro --data-dir "$S/data" scan          # expect 6 films, 3 ignored
uv run chiaro --data-dir "$S/data" analyze --tier all
uv run chiaro --data-dir "$S/data" serve --no-open --port 8765
```

In a browser, check every view: Library, a film, Compare with 3+ films, Groups → Demo Saga (the
brightness drop at part three is called out), Style map (warm and cool families apart), Patterns,
Status. Check both themes and the browser console. Stop the server afterwards.

## 4. Changelog and version

- `CHANGELOG.md`: user-visible changes sit under `## [Unreleased]` (or the new version heading)
  as Added / Changed / Fixed, with **Re-analysis required** when a tier version was bumped.
- The version in `pyproject.toml`, `src/chiaro/__init__.py`, `web/package.json` and both lock
  files agrees: `uv run python scripts/check_release.py vX.Y.Z` passes (`make version V=X.Y.Z`
  sets them).
- `make dist` builds, and the wheel contains `chiaro/api/static/index.html`.

## 5. Tagging

Only when the user asks to release. Follow [RELEASING.md](../../../RELEASING.md): on a
`chore/release-vX.Y.Z` branch from `dev`, set the version, move the changelog entries under the new
heading, `make check`, commit `chore(release): vX.Y.Z`, pull request into `dev`; then a pull
request from `dev` into `prod` (merge commit, not squash), then
`git tag -a vX.Y.Z origin/prod -m "Chiaro X.Y.Z"` and `git push origin vX.Y.Z`; last, a pull
request from `prod` back into `dev` (merge commit). Never push to `dev` or `prod` directly.
CI (`.github/workflows/release.yml`) verifies the tag, runs the checks, builds and publishes the
GitHub Release. Report the Actions run link and the release page.

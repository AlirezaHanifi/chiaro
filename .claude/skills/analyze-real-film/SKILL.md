---
name: analyze-real-film
description: Run Chiaro's analysis on real films in a throwaway data directory and judge whether the results are right: values versus what the frames show, flags, exclusions, speed, and the dashboard. Use after changing analysis or similarity code, when calibrating a reference scale, when a user reports a number that looks wrong, or to measure throughput.
---

# Analyze real films safely

Synthetic films prove the arithmetic; real films show whether the measures *mean* anything.
This skill never touches the user's real catalog or their film folders.

## Safety

- Use a fresh data dir in the scratchpad or `/tmp`, never the default one: pass `--data-dir` or
  set `CHIARO_DATA_DIR` on **every** command.
- Library folders are read-only to Chiaro by design. Do not copy, move or rename the user's films,
  and do not add sidecar files next to them.
- Only analyze films the user pointed you to. Prefer adding the film's own folder as the library,
  not a whole drive.
- Stop servers you started, and only those, when you are done.

## Run

```bash
export CHIARO_DATA_DIR=<scratch>/realdata
uv run chiaro doctor                       # FFmpeg found? data dir writable?
uv run chiaro library add "<folder of film A>"
uv run chiaro library add "<folder of film B>"
uv run chiaro scan                          # check: films found, nothing unexpected ignored
time uv run chiaro analyze --tier survey    # survey speed
time uv run chiaro analyze --tier deep      # deep speed
uv run chiaro status --json
```

The deep tier picks its decoder per codec (`media/decode.py`): hardware for HEVC/VP9/AV1/ProRes
on macOS, software otherwise. Each analysis records the one it used in `summary_json` → `decoder`.
To compare, rerun the deep tier with `CHIARO_HWACCEL=off` (software) or `=videotoolbox` (forced).
Two workers share the machine, so time films one at a time (`--workers 1`) when measuring speed.

Run long analyses in the background and wait for completion. A feature film takes seconds to a
minute for the survey and several minutes for the deep tier per worker.

## Judge the numbers

Pull the facts with the API (`uv run chiaro serve --no-open --port 8766`, then
`curl -s localhost:8766/api/films/<id>`), or read the catalog directly:

- **Duration, picture size, HDR**: does `media` match `ffprobe`?
- **Bars**: is `letterboxed` set for a scope film, and does the crop height match its aspect?
- **Credits**: is the credits start plausible (look at the frame at that time in the sprite or
  stills)? A false positive in a dark final act is the classic failure.
- **Survey vs deep**: brightness, warmth and saturation should agree within about one reference
  scale. A larger gap means keyframes are unrepresentative or the sampling has a bug.
- **Cuts (deep)**: is the cutting rate plausible for the film (about 5–15 cuts/min for most modern
  features)? Spot-check a few cut times against the sprite.
- **Palette and names**: do the named colors match what you see in the stills?
- **Flags**: `sparse_keyframes`, `few_samples` and `hdr_tonemapped` should be explainable from the
  file.

To compare two films, put their values side by side in reference-scale units
(`(a - b) / REGISTRY[k].scale`). Visibly different films should be ≥ 1 scale apart on the measures
where they differ, and look-alikes < 1.

## Check the dashboard

Build the web app if needed (`npm --prefix web run build`), then serve the scratch catalog and open
the Film, Compare (both films) and Status pages in a browser. Hover the color timeline and curves;
check that there are no console errors.

## Report

Write down: per-film survey and deep wall time (and × realtime), values that look wrong with the
evidence, and any flags that fired. Record throughput in `docs/DESIGN.md` §5 when it changes
materially. File real defects as tasks in `specs/001-film-visual-atlas/tasks.md` or fix them with a synthetic-film regression test that
reproduces the issue.

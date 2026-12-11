---
name: add-metric
description: Add or change a Chiaro measurement end to end (registry, per-sample or per-film computation, ground-truth test, version bump, docs, UI). Use when asked for a new visual measure (e.g. "grain", "skin tone share", "shot scale"), when changing how an existing measure is computed, or when a measure's number looks wrong.
---

# Add or change a measurement

A measure is a promise: same definition for every film, readable by a person, stable across
versions. Follow these steps in order.

## 1. Decide what it is

Write down, before any code:

- **Definition**: how it is computed, in one or two sentences someone could reimplement.
- **Unit** and **direction** ("Higher means …").
- **Level**: per sample, then aggregated (most measures), or per film only (cut rate,
  palette diversity)?
- **Tier**: can keyframes at 256 px measure it (`survey`), or does it need dense frames (`deep`)?
- **Reference scale**: about the difference between two films that a viewer would notice. This
  weights it in similarity, so get it from real films (skill `analyze-real-film`), not guesswork.
- **In similarity?** Only if it describes the look, not editing or metadata.

If it depends on other films (percentiles in the collection, z-scores), it is not a stored
measure. It belongs in `insights/` and must be computed at query time (constitution III).

## 2. Implement

- `src/chiaro/analysis/metrics.py`: add a `Metric(...)` to `REGISTRY`, with `range` as the typical
  display range for axes. If it is per-sample, add it to `SAMPLE_METRICS`. If it should drive
  similarity, check how `DESCRIPTOR_METRICS` is derived.
- Per-sample: compute it in `analysis/measure.py` vectorized over the batch (shape `(n, h, w, 3)`
  OKLab), on the cropped picture. Never use Python loops over pixels.
- Per-film: compute it in `analysis/profile.py` from kept samples (`keep` already excludes black
  frames and credits).
- Deep-only: `analysis/cuts.py` or the `tier == "deep"` branch in `pipeline.py`.
- Bump `VERSIONS[tier]` in `analysis/pipeline.py` if any stored number changes meaning. The planner
  re-queues everything, so mark the CHANGELOG.md entry **Re-analysis required**.

## 3. Prove it with ground truth

Add a case to `tests/integration/test_survey.py` (or `test_deep.py`) using `tests/synth.py`:
build a film whose correct value you can compute by hand (solid colors, known bars, known cuts),
then assert within a stated tolerance. Add a unit test for any pure helper. Then run:

```bash
uv run pytest tests/unit tests/integration -q
```

## 4. Docs and UI

```bash
uv run python scripts/gen_metrics_doc.py    # regenerates the table in docs/METRICS.md
```

Then:
- If the measure needs more explanation than the table gives (a new exclusion, a new flag), add
  prose to `docs/METRICS.md`.
- The web app reads definitions from `/api/metrics`, so tooltips, selects, Patterns and Compare pick
  the measure up automatically. Check `web/src/lib/format.ts` (`metricValue`) for unit formatting,
  and add the key to `DOT_METRICS` in `routes/Compare.tsx` (or `CURVE_METRICS` in
  `routes/Film.tsx`) only if it deserves a default slot.
- If shifts should describe it in sentences, add its phrase pair to `_WORDS` in `insights/evolution.py`
  (`"warmer", "cooler"` style).

## 5. Check on real films

Run the `analyze-real-film` skill on at least two films with visibly different looks. Confirm the
values match what you see, and that the reference scale puts them a sensible number of scales
apart.

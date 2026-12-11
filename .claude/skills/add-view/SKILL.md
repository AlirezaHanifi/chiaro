---
name: add-view
description: Add a Chiaro dashboard view, or a new chart inside an existing view, following the project's API, URL-state and charting rules. Use when asked for a new page (e.g. "a decade view", "director profile"), a new visualization, or a new API endpoint that a view will consume.
---

# Add a view or chart

## 1. Start from the question

Write the one question the view answers ("How does each director's palette differ?") and put it in
the page subtitle. If the question is already answered by an existing view with a different
filter, extend that view (or a link with URL params) instead of adding a page.

## 2. API first

If new data is needed:

1. Add the endpoint in `src/chiaro/api/routes/<area>.py`. Keep collection math in `insights/`
   and SQL in `catalog/queries.py` or near the route.
2. Add a contract test in `tests/contract/test_api_<area>.py` against the session-scoped
   `analyzed_library` (demo films with known structure).
3. Document it in `specs/001-film-visual-atlas/contracts/http-api.md` with the real response shape.
4. Add the response type to `web/src/api.ts` (the only place API types live).

Endpoints over the whole collection must stay under 300 ms at 2,000 films. Use the cached
`insights.collection.load(conn)` vectors and never per-film artifact files in a loop.

## 3. The view

- Add `web/src/routes/<Name>.tsx` exporting `<Name>View`, register it in `web/src/main.tsx`, and add a
  nav link in `App.tsx` only if it is a top-level destination.
- Read data with `useApi<T>(path)`; the path is the React Query key.
- Every user choice (measure, color-by, ids, filters) lives in the URL via `useSearchParams` with
  `{ replace: true }`, so it can be bookmarked.
- Reuse components: `MetricSelect` and `MetricTerm` (definitions on hover), `PaletteBar`, `Strip`,
  `ColorTimeline`, `SeriesChart`, `DotRange`, `Tooltip`, `FilmPicker`, `FilmCardView`.
- Plan an empty state for: no films analyzed, too few films for the view, and loading
  (`skeleton`).

## 4. Charts

Use hand-written SVG (or canvas for dense data), sized with `useWidth`, and follow the rules in
docs/DESIGN.md §4:

- one y-axis; ticks from `lib/scale.ts` (`niceDomain`, `ticks`);
- a hover tooltip on every mark (hit targets larger than the mark); text in ink colors;
- categorical color: `assignSlots(values, SCATTER_SLOTS)` + `seriesVar(slot)`, with "other" in
  `var(--other)` and a legend;
- magnitude: the `--seq-*` blue ramp; a film's own colors only when the color *is* the data;
- caveats (⚠ + reason) for films with `CAVEAT_FLAGS`.

## 5. Verify

```bash
npm --prefix web run typecheck && npm --prefix web test && npm --prefix web run build
uv run pytest tests/contract -q
```

Then run the demo library (`scripts/make_demo_library.py … --data-dir …`, `chiaro analyze`,
`chiaro serve --no-open`), open the view in a browser, and check it in **both themes** and at a
narrow width. Hover every chart, then check the browser console for errors.

# HTTP API Contract

Base URL: `http://127.0.0.1:<port>/api`. JSON in and out. Errors use `{"detail": "<message>"}` with
400 (invalid input), 403 (not allowed on a server that accepts remote connections, or no
permission), 404 (unknown id), 409 (conflict), 422 (schema validation, e.g. `bins` out of range),
501 (no system dialog or file manager), 502 (Wikidata cannot be reached). The machine-readable
schema is served at `/api/docs` and `/api/openapi.json`; this document is the human contract,
`web/src/api.ts` mirrors the response types, and `tests/contract/` asserts the shapes below against
a real analyzed collection.

Metric values are in display units (`/metrics` gives each one's unit, scale and direction). Times in
`series` are fractions of runtime unless named `_s` or `t` (seconds).

## Common objects

- **Swatch**: `{hex, share, name, lab?: [L, a, b]}` (`lab` on film detail and group "typical" palettes)
- **MetricValue**: `{value, p10, p50, p90}`; the percentiles are `null` for film-level metrics
  (`cut_rate`, `shot_length`, `palette_diversity`)
- **FilmCard**:
  ```
  {id, title, original_title, year,
   season, episode (null unless an episode; `title` stays "Show S01E02"),
   episode_title (the episode's own name once matched online, else null),
   directors: [str], franchises: [{id, name}],
   status: "pending" | "queued" | "analyzing" | "survey" | "deep" | "survey+deep" | "failed" | "offline",
   progress: 0–1 | null, error: str | null,
   tier: "survey" | "deep" | null, stale: bool,           # stale = analyzer version moved on
   palette: [Swatch] (≤ 6), strip: [hex | null × 48],     # dominant color per 1/48 of runtime
   metrics: {key: number}, flags: [str], still: url | null,
   duration, added_at, analyzed_at}
  ```
  `status` is `offline` when the primary file is missing, `analyzing` while the first analysis runs,
  `<tier>+<kind>` (for example `survey+deep`) while a further tier runs over an existing result,
  the tier name once analyzed, `queued` or `failed` from the job state, else `pending`.
- **Series**: `{bins, duration, tier, metrics: {key: [number | null × bins]},
  strip: [[[cell, share], …] per bin], cells: {cell: hex}, excluded: [share × bins],
  credits: {start, end} | null}`. `strip` lists up to 4 vocabulary cells per bin; `excluded` is the
  share of each bin removed as black or credits.
- **Mood** (film detail `moods`, sorted by `share`): `{name: "teal & charcoal", palette: [{hex, name, share}] (≤ 5),
  share: percent 0–100 of picture time where it is the strongest mood (moods sum to ~100),
  series: [weight × mood_bins] (0..1, summing to 1 over moods per bin, all 0 where a bin is fully
  excluded; bins span the whole runtime), peak: seconds where it dominates most}`. Per-film NMF over
  the vocabulary histograms of kept samples; at most 5 moods, none under 4%. Stored in the analysis
  artifact (`looks.json`), not in the database.
- **vocabulary** (film detail): the film's cells of the fixed 200-cell vocabulary with ≥ 0.2% share,
  dark to light; `hex` is the film's own mean color for the cell, `name` the vocabulary name.
  Computed at query time from the stored histogram. `stills[i].palette` is built from the kept
  samples within half a still-segment of the still's time.

## System

| method | path | response |
|---|---|---|
| GET | `/health` | `{version, ffmpeg: {found, version}, data_dir, films, workers, folders: {browse, dialog}}`. `folders.browse` is true when the server listens on loopback only; `folders.dialog` also needs a system dialog tool |
| GET | `/metrics` | `[{key, name, short, definition, unit, direction, tier, range: [lo, hi], scale, signed, similarity}]` |
| GET | `/vocabulary` | `[{index, name, hex, band, sector, level}]` (200 cells) |
| GET | `/settings` | `{workers, effective_workers, deep_auto, min_duration_s, paused, rescan_minutes, match_online}` |
| PATCH | `/settings` | any of the writable fields → updated settings; `effective_workers` is ignored; 400 on an unknown field or out-of-range value (`workers` 0–64, `min_duration_s` 0–21600, `rescan_minutes` 1–1440) |
| GET | `/system/storage` | `{data_dir, source: "flag"\|"env"\|"default", default_dir, total_bytes, parts: [{key: "database"\|"analyses"\|"stills"\|"other", name, path, bytes, description, recreatable}], libraries: [{path, kind}], libraries_note, reveal: {available, label}, platform}`. Sizes are cached for about 20 s; `parts` bytes sum to `total_bytes`; `other` appears only when non-zero |
| POST | `/system/storage/reveal` | Opens the data folder in the system file manager (`open`, `xdg-open`, `explorer`). Takes no path: only the server's own data dir. 403 when the server accepts remote connections, 501 without a file manager → `{opened}` |

## Sources and scanning

A source is a folder or a single video file. The URL path and table keep the name `libraries`.

| method | path | request | response |
|---|---|---|---|
| GET | `/libraries` | | `[{id, path, kind: "folder"\|"file", enabled, reachable, added_at, last_scan_at, files, ignored, offline}]`, watched (enabled) sources only |
| POST | `/libraries` | `{path}` or `{paths: [...]}` | `{path}`: 201 with the source; 400 if missing, not a folder or video, or invalid; 409 if already watched (itself or by a folder above). `{paths}`: 201 `{added: [{id, path, covered_by, included?}], already: [...], errors: [{path, error}]}`, so a multi-selection is never refused as a whole; with `review: true` the new sources are scanned first and the reply also has `review` (as `/libraries/review`). A folder absorbs sources inside it; a hand-picked file that was ignored is included (`included: true`) |
| DELETE | `/libraries/{id}?forget=` | | 204; 404 if unknown. Default: stop watching, keep its films and results (they show as offline and come back when the files are added again from anywhere). `forget=true`: delete them |
| GET | `/libraries/review` | query `ids` (comma-separated source ids) | `[{media_id, file, path, duration, ignored, explanation, film_id, title, year, season, episode, directors, provenance, match: null \| {state: "unsure"} \| {state: "matched", id, url}}]`: what adding found; 400 on bad ids |
| GET | `/libraries/{id}/ignored` | | `[{id, path, name, reason, explanation, duration}]`: videos that do not count as films, and why. `reason` is one of `short`, `sample`, `extras`, `hidden`, `unreadable`, `excluded` |
| POST | `/media/{id}/include` | | 202 `{included: true}`; the video counts as a film from now on (kept across rescans); 404 if not ignored or unreadable |
| POST | `/media/{id}/exclude` | | 202 `{excluded: true}`; leave a video out (it stays out on rescans until included); 404 |
| POST | `/scan` | `{library_id?}` | 202 `{started: true}` (a scan of every source); 409 when no background runner is attached |
| GET | `/folders?path=` | | folder listing for choosing sources, see Folder choosing below |
| POST | `/folders/pick?kind=folder\|files` | | opens the system dialog, see Folder choosing below |

### Folder choosing

Both endpoints return **403** when the server was started with a non-loopback host
(`--allow-remote`).

`GET /folders?path=` lists one folder (`path` defaults to the home folder):

```json
{
  "path": "/Users/me/Movies",
  "parent": "/Users/me",
  "videos": 14,
  "folders": [{"name": "Heat (1995)", "path": "/Users/me/Movies/Heat (1995)"}],
  "files": [{"name": "Heat.mkv", "path": "/Users/me/Movies/Heat.mkv", "size": 5368709120}],
  "truncated": false,
  "places": [{"name": "Home", "path": "/Users/me"}, {"name": "Media", "path": "/Volumes/Media", "drive": true}]
}
```

- `videos`: video files directly inside `path` or one level down. Counting stops after 2,000
  entries.
- `folders` and `files`: non-hidden subfolders and video files, sorted case-insensitively, at most
  500 each (`truncated` says if there were more folders).
- `places`: Home, Movies/Videos/Desktop/Downloads when they exist, and mounted drives (`/Volumes` on
  macOS; `/media/<user>` and `/mnt` on Linux).
- Errors: 404 (no such path), 400 (not a folder), 403 (no permission, or remote server).

`POST /folders/pick` opens the system dialog on the server's computer and waits for the owner's
choice (up to 10 minutes):

- `kind=folder` (default): 200 `{"path": "/Volumes/Media/Movies", "videos": 120}` when a folder was
  chosen, `{"path": null}` when the dialog was cancelled or timed out.
- `kind=files`: 200 `{"paths": [...]}`, video files only (`[]` if cancelled).
- 400 for another `kind`; 501 when the system has no dialog (the UI then uses the in-app browser).

## Online matching

Every call here is an explicit request from the owner, so it may reach the network even when the
*Match titles online* setting is off. Only the title (and year) is sent.

| method | path | request | response |
|---|---|---|---|
| GET | `/films/{id}/matches?q=&year=` | | Wikidata candidates `{query, candidates: [{id, title, original_title, year, directors, description, kind, score, url}]}`; `q` and `year` override the film's; 404; 502 |
| PUT | `/films/{id}/match` | `{candidate}` | apply a candidate (source `online`: replaces file-name guesses, never NFO or owner values) → `{external_id}`; 400 without a wikidata id and title |
| DELETE | `/films/{id}/match` | | 204; forget the match |
| GET | `/match` | | progress `{running, total, done, matched, unsure, error}` |
| POST | `/match` | `{retry?, ids?}` | 202 `{started, running, total, done, matched, unsure, error}`; starts matching unmatched films (all, or only `ids`) in the background; without `ids` also each unmatched TV show, as one item (its episodes get titles, years and directors); `retry` also retries those left unsure; `started` is false when a run is in progress |

## Films

| method | path | notes |
|---|---|---|
| GET | `/films` | query: `q` (title, original title, director, franchise, or an exact year), `status` (`analyzed`, `deep`, `survey`, `pending`, `failed`, `offline`), `group` (id), `flag`, `sort` (`title`, `year`, `added`, or a metric key; default `title`), `order` (`asc`/`desc`), `min_<metric>`, `max_<metric>`. → `{films: [FilmCard], total}`; 400 on an unknown status, sort key, metric or order; films without the sort metric come last |
| GET | `/films/{id}` | FilmCard + `{genres, provenance: {field: "filename"\|"folder"\|"online"\|"nfo"\|"user"}, external: {id, url} \| null, groups: [{id, kind, name, source}], metrics_full: {key: MetricValue}, palette: [Swatch] (all), hue: [36 shares], exclusions: {black_share, credits_share, credits_start, kept_samples, total_samples}, cuts: [seconds] \| null, stills: [{url, t, palette?: [{hex, name, share}] (≤ 5)}], moods: [Mood] (`[]` until analyzed at the current version), mood_bins: 200 \| null, vocabulary: [{cell, hex, name, share}], sprite: {url, cols, rows, tile_w, tile_h, times: [t]} \| null, analysis, analyses: [analysis], media: [{id, path, present, size, ignored_reason, primary, info: {duration, width, height, sar, fps, codec, pix_fmt, color_*, rotation, bit_depth, hdr} \| null}]}`; analysis = `{id, tier, version, status, finished_at, elapsed_s, samples, flags, excluded, error, current}`; 404 |
| GET | `/films/{id}/series` | query `bins` (12–720, default 360). → Series. Bins are resampled exactly from the stored 360-bin sums; 404 before the film has an analysis |
| PATCH | `/films/{id}` | `{title?, original_title?, year?, directors?: [str], franchises?: [str]}`; edited fields become `user`-sourced and survive rescans; answers the film detail. 400 on unknown field, empty title or a year outside 1878 to (this year + 2) |
| GET | `/films/{id}/similar` | query `limit` (1–50, default 8). → `[{film: FilmCard, similarity: 0–100, differences: [{metric, delta, scaled}]}]` |
| POST | `/films/{id}/prioritize` | 202 `{queued: true}`; queues the film's missing tiers at the front (deep too, even when automatic deep analysis is off) |
| POST | `/films/{id}/reanalyze` | query `tier` (`survey`/`deep`; omitted = every tier); 202 `{queued: true}`; 400 on an unknown tier |
| GET | `/films/{id}/export` | query `format=json\|csv`; attachment `<slug>.chiaro.json` / `.csv` with metric definitions |

## Comparison

| method | path | notes |
|---|---|---|
| GET | `/compare` | query `ids=1,2,3` (2–40 distinct), `bins` (12–720, default 120). → `{films: [CompareFilm], similarity: [[0–100]], pairs: [{a, b, similarity, differences}], bins}`; `CompareFilm` = `{id, title, year, directors, franchises, status, tier, flags, palette, metrics, metrics_full, strip, still, stills, sprite, hue, duration, exclusions, series: Series}`; 400 on fewer than 2, more than 40, or malformed ids; 404 on an unknown film. `pairs` lists every pair (780 at 40 films; the differences cost microseconds each, the response stays well under a second) |

## Groups

A **series** is a franchise whose members are all episodes (films with a season and episode).

| method | path | notes |
|---|---|---|
| GET | `/groups` | query `kind` (`franchise`, `director`, `custom`; 400 otherwise). → `[{id, kind, name, source, external_id (a series' Wikidata id; `""` = tried, no clear match; null = not tried), series (a franchise whose members are all episodes), episodes (all members are episodes), seasons (distinct seasons of a series, 0 otherwise), count, analyzed, years: [min, max] or [] when no film has a year, palette: [Swatch], film_ids, strips: [[hex × 48] per analyzed film, first 12]}]`. Empty non-custom groups are left out |
| GET | `/groups/{id}` | `{id, kind, name, source, external_id, series, episodes, films: [FilmCard]}` in group order (a series: by season and episode; custom: position; otherwise year); 404 |
| POST | `/groups` | `{name, film_ids}` → 201 with the custom group; 400 without a name; 404 on an unknown film id; 409 on a duplicate name (case-insensitive) |
| PUT | `/groups/{id}/members` | `{film_ids}` (order = position) → the group; 404 on an unknown group or film id; 409 for other kinds than custom |
| PATCH | `/groups/{id}` | `{name}` renames a custom group → the group; 409 for other kinds or a name clash |
| DELETE | `/groups/{id}` | custom only (409 otherwise); 204 |
| GET | `/groups/{id}/evolution` | query `season` (only that season's episodes; 400 if the group is not a series) → `{group: {id, kind, name, source}, films: [FilmCard + metrics_full] (analyzed, in group order), pending: [FilmCard], series: {metric: [value per film]}, shifts: [{from_id, to_id, metric, from_value, to_value, delta, scaled, text}], eras: [{directors, film_ids, traits: [{metric, value, others, scaled, text}], summary}], typical: {values: {metric: {mean, min, max}}, palette: [Swatch]}}`. Shifts are sorted by `|scaled|`; `metric` may be `palette` (Hellinger distance between palettes) |
| GET | `/groups/{id}/seasons` | series only (400 otherwise, 404 unknown): `[{season, count, analyzed, film_ids (all episodes, in episode order), palette: [Swatch] (merged over analyzed episodes), strips: [[hex × 48] per analyzed episode, in order], metrics: {key: median over analyzed episodes}, years: [min, max] or []}]` ordered by season; computed at query time |
| GET | `/groups/{id}/matches?q=` | series only; Wikidata series candidates `{query, candidates: [{id, title, original_title, year, directors (the show's, else its creators), description, kind: "series", score, sitelinks, url}]}`; `q` overrides the show name; 400 if the group is not a series, 502 if Wikidata cannot be reached |
| PUT | `/groups/{id}/match` | `{candidate}`: apply a candidate to the show and fetch its episodes from Wikidata: sets the group's `external_id`, each episode's `episode_title`, `year` (air year) and directors (the episode's own, else the candidate's); source `online`, so NFO and owner values stay. → `{external_id, episodes}` (`episodes` = how many of the group's episodes Wikidata knew); 400 without a wikidata id and title or for a non-series, 502 if Wikidata cannot be reached |
| DELETE | `/groups/{id}/match` | series only; 204; forget the show's match (400 for a non-series) |

## Collection insights

| method | path | notes |
|---|---|---|
| GET | `/atlas` | `{points: [Point], films: [FilmCard], episodes: [{id, series, title, x, y}], axes: {x: [{metric, r}], y: [{metric, r}]}, count, items, layout}`. One point per title: a film, or a whole TV show (episodes = films with a season/episode; the show's look is the mean of its episodes' palette, measures and brightness arc, and the map is laid out on films and shows together at query time). `Point = {key, kind: "film"\|"series", id, label, year, x, y, distinctiveness, episodes, group_id, directors, franchise, palette, nearest}`: `key` is unique (`f<id>` or `s:<show>`); `id` is the film id (for a show, its first episode); `label` the film or show title; `year` the film's (show: earliest episode) or null; `episodes` the episode count (null for films); `group_id` the show's franchise group, to open `/groups/{id}` (null for films or when the show has no group); `palette` ≤ 5 swatches `{hex, share, name}`; `nearest` the 3 closest other points `{key, similarity}`. `episodes[]` places each show's episodes on the same map (`series` = the show's key). `films` holds the cards of film-kind points only. `count` counts points; `items` counts analyzed films and episodes; `layout` is `"titles"` (MDS over titles, episodes projected in) or `"episodes"` (fewer than 4 titles but ≥ 4 items: MDS over every item, each show at the mean of its episodes' positions, `axes` from the items). Coordinates are normalized to −1…1 (episodes may fall slightly outside); `axes` names the metrics most correlated with each axis (both keys always present, empty lists when there are too few points) |
| GET | `/trends` | the Patterns view. Query `metric` (default `brightness`), `x` (`year`, the default, or any metric key). → `{metric, x, points: [{id, title, year, value, p10, p90, x, show, season, episode, episode_title, group_id, directors}] (sorted by x), decades: [{decade, n, median, p25, p75}], fit}`. `x` on a point is the year when `x=year`, else the film's value of the x metric; films lacking a value on either axis are left out (with `x=year` that includes films without a year; with a metric on x, films without a year are kept and `year` may be null). `show` and `group_id` (the show's franchise group) are set for episodes, null for films. `decades` only when `x=year`, else `[]`. `fit` = `{n, r, slope, intercept}` (Pearson r, least-squares line of value on x, computed per request) or null with under 3 points or no spread. 400 on an unknown metric or x |
| GET | `/distinctive` | query `limit` (1–200, default 12). → `{most: [entry], least: [entry], count}`; entry = `{film: FilmCard, distinctiveness, nearest: {id, title, similarity}}`; both lists are empty with fewer than 3 analyzed films. `distinctiveness` (here and in `/atlas`) is 0–100: 100 minus the mean similarity to its 10 nearest films |

## Jobs

| method | path | notes |
|---|---|---|
| GET | `/jobs` | `{paused, workers, scanning, last_scan, now, films, counts: {queued, running, done, failed, cancelled}, coverage: {tier: films}, running: [{id, kind, film: {id, title, year}, progress, attempts, updated_at}], queued: [{id, kind, film, priority}] (first 20), failed: [{id, kind, film, error, attempts, updated_at}] (latest 100), throughput: {tier: {last_hour, avg_seconds}}}`; `last_scan` = `{finished_at, libraries, files, added, changed, moved, missing, ignored, films, enqueued, errors}` or null |
| POST | `/jobs/pause`, `/jobs/resume` | 202 `{paused}` |
| POST | `/jobs/{id}/retry` | 202 `{queued: true}`; 404 for an unknown job; 409 when the job is not failed or is already queued |

## Static

- `/stills/<fingerprint>/<file>` serves stills and sprites from the data directory (read-only; the
  24-hex fingerprint and the file name `still-NN.jpg` or `sprite.jpg` are pattern-checked, anything
  else is 404).
- `/assets/*` serves the built web app's assets; `/` and other non-API paths serve `index.html` so
  client routes deep-link (`/films/:id`, `/compare`, `/groups`, `/groups/:id`, `/atlas`, `/trends`,
  `/status`, and `/films/:id/card` for a palette card alone on the page). Unknown `/api/*`,
  `/stills/*` and `/assets/*` paths are 404.

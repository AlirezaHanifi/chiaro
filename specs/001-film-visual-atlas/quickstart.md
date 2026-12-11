# Quickstart: validating the Film Visual Atlas

Runnable scenarios that prove the product works end to end. The commands are documented in
[contracts/cli.md](contracts/cli.md) and the endpoints in [contracts/http-api.md](contracts/http-api.md).

## Prerequisites

- FFmpeg and FFprobe on `PATH` (`chiaro doctor` checks).
- `uv` and Node 20+ for development.

`make` installs and builds whatever is stale before each target below.

## Scenario A: fresh clone to dashboard (Story 1)

```bash
git clone … chiaro && cd chiaro
make
```

Expect: `uv sync`, `npm ci` and the web build run once, then the browser opens at
http://127.0.0.1:8765 with "Point Chiaro at your films". Run `make` again: no install or build
output, and the dashboard opens in under 3 s. With Chiaro running, run `make` in another terminal:
it says "Chiaro is already running at …" and opens the existing dashboard.

## Scenario B: automated suite (Stories 2 to 10 on synthetic films)

```bash
make check
```

Expected: everything passes. The integration tests generate films with known colors, letterbox
bars, cuts, a dark/bright franchise, credits, and episodes, then assert on the measured results
(SC-004, SC-007).

## Scenario C: demo library (no real films needed, Story 11)

```bash
make demo
#   6 one-minute synthetic films (5 with NFO sidecars) + 4 decoys in .demo/films, a catalog in
#   .demo/data with the minimum film length lowered and the library added; analysis starts at once
```

The Status page then lists the library with 6 films, 9 video files and 3 ignored (a sample, an
extras folder, a short clip). Survey and deep analysis finish within about a minute.

Check in the browser:

1. Library shows 6 films with palettes and strips; Status lists the library with 3 ignored files
   and an **Include** button on each (Story 2).
2. A film page shows palette, timeline, curves, frames, moods, and definitions on hover (Story 3).
3. Selecting two films and choosing **Compare** aligns them; the URL reopens the same comparison
   (Story 4).
4. **Groups → Demo Saga** shows the evolution view; the brightness drop at part 3 is called out
   (Story 5).
5. **Share** on a film opens the dialog; ticking two cards and two sizes downloads a zip of four
   numbered PNGs (Story 8).
6. **Style map** separates the warm and cool families; look-alikes come from the same family; the
   Patterns view plots a measure against year or another measure (Story 9).
7. **Status** shows the deep tier completed; film pages show cutting rate (Story 10); the storage
   panel lists the data folder and its parts (Story 12).

## Scenario D: add films without the command line (Story 2)

With a throwaway data dir (`make DATA=/tmp/chiaro-try`):

1. Click **Add films…**, tick a folder of films (or use **Add this folder**), and confirm. Expect
   the review of what was found, films appearing within seconds, and survey analysis continuing on
   the Status page.
2. Add films again, open a mounted drive under places, and tick a folder. Expect it to be listed
   on the Status page.
3. Tick one or two single film files, or use **System dialog…** if shown. Expect each to appear as
   a source of its own.
4. Remove a source. Expect its films to stay, offline; adding the files again reconnects them with
   their results.

## Scenario E: a series by season (Story 6)

Add a folder with episodes named `Show.S01E01…` and `Show.S02E01…`. Expect one series card in the
library with the season count; its page shows a row per season and a season-by-season chart;
opening a season lists only its episodes (`?season=2`); the whole-show chart marks the boundary.
With **Match titles online** on (or **Find match**), episodes gain titles, air years and directors,
and the show appears under *Directors*.

## Scenario F: real collection

```bash
make
```

Click **Add films…** and pick the folder of films.

Expected: films appear within seconds; survey results arrive at about 15 to 30 s per film per
worker; restarting mid-way resumes; renaming a file does not re-analyze it (SC-001 to SC-004).

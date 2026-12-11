# Chiaro

**Visual intelligence for your film collection.** Point Chiaro at the folders where your films
live. It finds them, measures how each one looks (light, color, contrast, palette, cutting), and
gives you a dashboard to explore a single film, compare several side by side, and see patterns
across the whole collection.

- **Explore a film.** Its palette, a color timeline from first frame to last, brightness and
  warmth curves, representative frames, and films that look like it.
- **Compare films.** From 2 to 40 titles at once, aligned on the share of runtime, so the 75% mark of a
  90-minute film lines up with the 75% mark of a 3-hour one.
- **Follow a franchise or a director.** See how the look evolves film by film. Chiaro calls out
  the biggest shifts in plain sentences ("Part Three is darker than Part Two: brightness
  77 → 31") and describes each director's era.
- **See the collection.** A style map where look-alike films sit together, patterns by release year or any measure,
  and the most and least distinctive films you own.

Every number has a definition one hover away. Measurements use a fixed perceptual color
vocabulary, so any two films are comparable, even when they were analyzed months apart.
Everything runs on your machine. Chiaro never modifies your film folders and makes no network
calls, unless you turn on title matching (below), which sends titles to Wikidata and nothing else.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/library-light.png">
  <img alt="The Chiaro library: a grid of eight films, each with a representative frame and a band of its dominant colors from start to end credits" src="docs/assets/library.png">
</picture>

## Why "Chiaro"

![The same scene lit two ways: flat light on the left, a single hard side light on the right](docs/assets/chiaroscuro.png)

*Chiaro* is Italian for "light" and also "clear". It is the first half of *chiaroscuro*
(literally "light-dark"), the painters' term for shaping a picture with strong contrast between
light and shadow, as Caravaggio, Rembrandt and Georges de La Tour did. Cinematographers took the
idea over: low-key lighting in German Expressionism, film noir and *The Godfather* is chiaroscuro
on film. ([Wikipedia: Chiaroscuro](https://en.wikipedia.org/wiki/Chiaroscuro))

That is what this app measures: how light or dark a film is, how hard its contrast, where its
shadows and highlights sit, and how that changes across a franchise or a director's career. The
second meaning, "clear", is the goal: turn a film's look into numbers you can read and compare.

The picture above is rendered by `scripts/make_readme_assets.py`: one scene lit flat, and lit
with one hard side light. Chiaro measures them like this:

| | Brightness | Contrast | Dynamic range | Shadows | Highlights |
|---|---:|---:|---:|---:|---:|
| Flat light (left) | 74 | 10 | 29 | 0 | 37 |
| Chiaroscuro (right) | 49 | 28 | 83 | 41 | 18 |

The side-lit version is darker, has almost three times the contrast and dynamic range, and puts
41% of the picture in shadow. A film shot this way shows the same signature in Chiaro, and its
evolution view points out when a series moves from one style to the other.

## A tour

![A short tour: library, a film, a show's episodes, a side-by-side comparison and the style map](docs/assets/tour.gif)

These pictures show a real library: *The Brutalist* (2024), *Bugonia* (2025) and the six
episodes of *A Knight of the Seven Kingdoms*, analyzed on a laptop. Titles, years and
directors were matched on Wikidata. The frames belong to their films' rights holders; regenerate
the images from your own library with `make readme-assets CATALOG=<data dir>`, or from synthetic
films with plain `make readme-assets`.

**A palette worth sharing.** Every film gets a card naming the film, with a frame, its colors by
share of the picture, their hex codes, and its color from start to end credits. Post, story or
wide; dark or light.

<p>
  <img src="docs/assets/card-the-brutalist.png" width="32%" alt="Palette card for The Brutalist (2024, dir. Brady Corbet): a frame, six swatches from near-black to pale blue-grey, and the color strip">
  <img src="docs/assets/card-bugonia.png" width="32%" alt="Palette card for Bugonia (2025, dir. Yorgos Lanthimos) on a light background: warm browns and olive greens">
  <img src="docs/assets/card-a-knight-of-the-seven-kingdoms-s01e01.png" width="27%" alt="Story-sized palette card for A Knight of the Seven Kingdoms S01E01: dark amber and olive tones">
</p>

**One film.** The frame strip, the color of every moment from start to end credits (each column
is a moment, its colors stacked by how much of the picture they cover), and curves for each
measure.

![The film page for The Brutalist: a large frame, a strip of representative frames, and the color timeline](docs/assets/film.png)

**A show, episode by episode.** Episodes are grouped by show. Chiaro points out where the look
shifts: episode 4 is the darkest, 11 points below episode 3, and twice as teal-and-orange.

![A Knight of the Seven Kingdoms: six episode frames and a brightness chart that dips at episode 4](docs/assets/group.png)

**Side by side.** Films aligned on the share of runtime, so the same point in each story lines up.

![Compare view: The Brutalist, Bugonia and two episodes, their color timelines stacked, and frames taken at the same points in each](docs/assets/compare.png)

**The whole collection.** The style map places look-alike films together and lists the most
distinctive and most typical ones. It gets more telling as the library grows.

![The style map: eight titles as dots, with the most distinctive and most typical lists](docs/assets/atlas.png)

## Quick start

```bash
make
```

That's all. The first run installs the Python environment and the web app's dependencies and
builds the web app; later runs skip whatever hasn't changed and start in about a second. Your
browser opens at http://127.0.0.1:8765. Click **Add films…** and pick the folder where your
films live (a drive, a NAS share, any folder with films in nested subfolders). Chiaro finds the
films, surveys each one in seconds, then refines them with a *deep* pass (dense sampling and
shot detection) in the background. Progress is on the Status page. Stop Chiaro with Ctrl+C at any
time; it resumes where it left off.

**No films at hand?** `make demo` builds a small synthetic library, including a franchise whose
look turns dark halfway, and opens it.

`make` needs three things on your machine and tells you if one is missing:

- [uv](https://docs.astral.sh/uv/) (`brew install uv`), which also fetches Python 3.13
- FFmpeg (`brew install ffmpeg`)
- Node 22.22 or newer (`brew install node`), only to build the web app

Other targets: `make dev` (hot-reloading web app), `make check` (all tests and linters),
`make dist` (build the wheel and source archive), `make help`.

**From a release instead of the source.** Each
[GitHub Release](https://github.com/AlirezaHanifi/chiaro/releases) has a wheel with the web app
already built, so only uv and FFmpeg are needed:

```bash
uv tool install ./chiaro-0.0.1-py3-none-any.whl
chiaro
```

## Adding films

- One **Add films…** button. It opens a browser inside the app: tick whole folders (watched for
  new films), single films, or both, or paste a path. A *System dialog…* button is there too.
  Films can live anywhere: different folders, external drives, a NAS.
- Then Chiaro shows **what it found** before anything is analyzed: each file, the title, year and
  director it read from it, and where each came from (file name, folder, NFO, Wikidata, you).
  From there you can check the titles on Wikidata (asked once, with an "always" option), fix a
  match, edit a film by hand, or **leave out** anything that is not a film. Left-out files stay
  out on rescans and can be added back.
- Chiaro only reads your files. Its catalog, analyses and stills live in its own data folder
  (`chiaro doctor` prints where), so nothing is lost when films move or disappear:
  - A moved or renamed film keeps its analysis, because files are identified by content. Add the
    new location and it reconnects.
  - An unplugged drive or a deleted file leaves the film in your library as *offline*, with all
    its results.
  - **Remove** stops watching a source and keeps its films; *Remove and forget* deletes them.

## Where your data lives

Your films are never copied or changed. Chiaro's own data (the catalog database, the analyses and
the stills) is in one folder, shown on the Status page with its size, a Copy button and a button
that opens it. By default:

| System | Folder |
|---|---|
| macOS | `~/Library/Application Support/Chiaro` |
| Linux | `~/.local/share/Chiaro` (or `$XDG_DATA_HOME/Chiaro`) |
| Windows | `%LOCALAPPDATA%\Chiaro` |

To use another place, run `chiaro --data-dir /path` or set `CHIARO_DATA_DIR=/path` (the flag wins).
Move the existing folder there first if you want to keep your results. The `analyses` and `stills`
parts can be deleted to free space; Chiaro rebuilds them, but re-analysis takes a while.

## How it finds and names films

- In folders, videos shorter than 40 minutes (configurable) are ignored as extras, along with
  samples, trailers and extras folders. Each source lists what it ignored and why, with an
  **Include** button. Films you add one by one always count.
- TV episodes (`Show.S01E02…`, `1x02`) always count, and each show becomes a group.
- Titles and years come from folder and file names
  (`The Brutalist (2024) [1080p]/…`, `Quiet.Rooms.1998.DVDRip.mkv`). Kodi/Jellyfin-style `.nfo`
  sidecars add directors and collections.
- **Standard titles (optional).** Turn on *Match titles online* in Status, or use *Find match* on
  a film, to look films up on [Wikidata](https://www.wikidata.org) (free, no account): the standard
  title, the original title, the release year and the directors. Only a title is sent. Chiaro
  applies a match by itself only when exactly one record fits the title and year; otherwise you
  pick from the candidates. NFO values and your own edits always win.
- Franchises come from collection folders (`Harry Potter Collection/`) and NFO sets. You can also
  save any selection of films as your own collection.
- Edit a film's title, year, directors or franchise in the app. Your edits survive rescans. Each
  film page says where its title, year and director came from.
- The library shows films first and each series as one card, with a band per episode.

## Share

Every card is drawn in your browser, nothing is uploaded: a post (1080×1350), a story
(1080×1920) or a wide image, on dark or light. Download it, copy it, or share it directly where
the browser allows.

- **A film's palette**: title, year, director, a frame, the colors with hex codes sized by their
  share of the picture, and the color strip from start to end credits.
- **A film in numbers**: its most telling figures, such as how much of the picture sits in
  shadow, its shot count, or where it ranks in your library ("darkest of your 40 films").
- **A series or group**: one color band and palette per episode or film, in order.
- **A comparison**: up to four films' colors and the measures where they differ most.

## Documentation

| | |
|---|---|
| [docs/DESIGN.md](docs/DESIGN.md) | product reasoning, architecture, visual design, performance |
| [docs/METRICS.md](docs/METRICS.md) | what every measurement means and how it is computed |
| [AGENTS.md](AGENTS.md) | development guide: commands, layout, rules, workflow |
| [CHANGELOG.md](CHANGELOG.md) | what each release contains |
| [RELEASING.md](RELEASING.md) | branches (`dev`, `prod`), pull requests, and how a version is tagged and published |
| [.specify/memory/constitution.md](.specify/memory/constitution.md) | the project's non-negotiable principles |
| [specs/001-film-visual-atlas/](specs/001-film-visual-atlas/) | the feature spec: requirements, plan, research, data model, API and CLI contracts, tasks |

## Command line

`make` covers everyday use. The `chiaro` command underneath (`uv run chiaro …`) also works on its own:

```
chiaro                      # same as `chiaro serve`: dashboard + background analysis
chiaro serve [--port 8765] [--workers N] [--no-open] [--allow-remote]
chiaro library add PATH... | list | remove ID [--forget]
chiaro scan                 # rescan libraries once
chiaro analyze [--tier survey|deep|all] [--workers N] [--limit N]   # run queued analyses in the foreground
chiaro status | metrics | doctor      # status, metrics and scan also take --json
```

All commands take `--data-dir` (or `CHIARO_DATA_DIR`; with make, `make DATA=…`). The default is
your platform's user data directory. Deep analysis uses hardware decoding where it is faster (HEVC
on macOS). Set `CHIARO_HWACCEL=off` to force software decoding.

## License

MIT

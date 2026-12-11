# Feature Specification: Film Visual Atlas

**Feature Branch**: `001-film-visual-atlas`

**Created**: 2026-12-11

**Status**: Implemented

**Input**: A standalone application where the owner points at a directory containing a movie
collection. It automatically discovers, analyzes, and indexes movies and makes results available
through a centralized dashboard that is independent of individual analyses and gives a unified view
of the entire collection. The owner explores movies individually and compares them collectively:
visual identities and palettes of different movies, visual trends across franchises and sequels,
visual styles of different directors, changes in brightness, saturation, contrast and color
temperature, recurring visual patterns and distinctive styles. Example: select the whole Harry
Potter franchise and see how its visual identity evolved, with measurable indicators, color
analysis, and representative frames. A movie visual intelligence platform, not a color extraction
tool.

## Product framing

Chiaro answers three kinds of questions about a personal film collection:

1. **What does this film look like?** (identity: palette, tone, color over its runtime, key frames)
2. **How do these films differ?** (comparison: two to forty titles, aligned and measured)
3. **What patterns exist across my collection?** (groups, evolution over a series or its seasons,
   directors, eras, look-alikes, outliers)

Every answer is backed by named, defined measurements and by the frames that produced them. Every
chart and palette can leave the app as a picture that names its film and shows the frames whole.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - One command from clone to dashboard (Priority: P1)

The owner clones the repository and runs `make`. Missing prerequisites are named with the command
that installs them. Everything that can be installed or built locally is, and the dashboard opens
in the browser. Running `make` again starts in about a second, because nothing is rebuilt unless
its inputs changed.

**Why this priority**: nothing else is reachable until the app runs, and every extra setup step
loses people.

**Independent Test**: on a clean checkout with uv, Node and FFmpeg installed, `make` ends with the
dashboard open. A second `make` runs no install or build step.

**Acceptance Scenarios**:

1. **Given** a fresh clone, **When** the owner runs `make`, **Then** dependencies are installed, the
   web app is built, and the dashboard opens at http://127.0.0.1:8765.
2. **Given** FFmpeg is missing, **When** the owner runs `make`, **Then** it stops before installing
   anything and says how to install FFmpeg.
3. **Given** Chiaro is already running on the port with the same data directory, **When** the owner
   starts it again, **Then** the existing dashboard opens and no second server starts.
4. **Given** another program holds the port, **When** the owner starts Chiaro, **Then** it says so and
   suggests another port. It does not print a stack trace.
5. **Given** an installed package, **When** the owner runs plain `chiaro`, **Then** the dashboard
   starts (serve is the default command).

---

### User Story 2 - Add films from anywhere and watch the library fill in (Priority: P1)

On first start the library is empty and the app offers **Add films…**. It opens an in-app browser
with places (Home, Movies, Desktop, mounted drives), subfolders and video files with a checkbox
each, an up button, a path field, and a count of video files so the owner can tell they are in the
right folder. Where the computer has a system file dialog, a **System dialog…** button opens it
for picking films instead. The owner can add a folder (watched for new films), one film, or several
films, from anywhere on the system, or add the folder they are looking at. Chiaro finds every film,
identifies title and year, and starts analyzing in the background. The library shows every
discovered film at once (with a placeholder), then fills each card with its palette, a color strip,
and a representative frame as analysis completes. After adding, a review lists what was found:
each video, the film it became, and why any video was left out. Closing and reopening Chiaro
resumes where it left off; adding new files later analyzes only the new ones.

**Why this priority**: nothing else works without a discovered, analyzed, persistent library. On its
own it already delivers a visual catalogue of the collection.

**Independent Test**: start with an empty catalog, add a folder of three short test videos and
one non-video file from the app, and confirm three films appear, get analyzed, show palettes and strips, survive
a restart without re-analysis, and that adding a fourth video analyzes only that one.

**Acceptance Scenarios**:

1. **Given** an empty library, **When** the owner ticks a folder in the in-app browser (or adds the
   folder they are in) and confirms, **Then** it is added and scanning starts. Cancelling changes
   nothing.
2. **Given** the in-app browser, **When** the owner opens a folder, **Then** they see its subfolders,
   its video files, and how many video files it holds directly or one level down.
3. **Given** a folder with films in nested subfolders, **When** it is added, **Then** every video
   file above the minimum length appears in the library with a parsed title and year, and non-video
   files, samples, trailers and extras are ignored with a stated reason.
4. **Given** a folder of episodes (`Show.S01E01` to `Show.S01E06`, 30 to 42 minutes each), **When** it
   is added, **Then** six entries titled "Show S01E0N" appear, grouped by show, none ignored for
   length.
5. **Given** the owner picks one or several video files (in the browser or the system dialog),
   **When** they confirm, **Then** each becomes a source of its own; a hand-picked video that would be ignored is included.
6. **Given** a path already watched, or inside a watched folder, **When** the owner adds it, **Then**
   the app reports it as already watched. A folder added above existing sources takes them over.
7. **Given** an overlapping or invalid path, **When** the owner adds it, **Then** the app shows the
   same readable error the API gives.
8. **Given** analysis is running, **When** the owner quits and restarts Chiaro, **Then** completed
   films keep their results and unfinished work resumes automatically.
9. **Given** an analyzed library, **When** the owner renames or moves a file, **Then** the film keeps
   its results without re-analysis.
10. **Given** an analyzed film whose file disappears (an external drive is unplugged), **Then** the
    film stays in the library marked offline with its results intact.
11. **Given** the owner removes a source, **Then** its films and results stay as offline, unless the
    owner chooses to forget them. Adding the same files again from anywhere reconnects them by
    content, with their results.
12. **Given** a source with ignored videos, **When** the owner opens it, **Then** each ignored video
    is listed with a plain reason and an **Include** button. Changing the minimum length applies to
    files already seen.
13. **Given** a film whose file fails to decode, **When** analysis runs, **Then** the film shows a
    readable error and the rest of the queue continues.
14. **Given** Chiaro serves beyond this machine (`--allow-remote`), **When** any client asks to
    browse folders or open the dialog, **Then** the request is refused and the app offers only the
    path field.

---

### User Story 3 - Explore one film's visual identity (Priority: P1)

From the library, the owner opens a film and sees its visual identity on one page: its dominant
palette with shares, a color timeline across the runtime, how brightness, contrast, colorfulness,
saturation and warmth evolve over the film, a hue distribution, the recurring color moods the film
keeps coming back to, the colors it uses from the fixed vocabulary, a set of representative frames
across the runtime (each with its own palette), key measurements with their definitions and spread,
data-quality flags (HDR, monochrome, letterboxing detected, credits excluded), and the films in the
collection that look most similar.

**Why this priority**: it is the unit of understanding every comparison builds on, and makes the
library immediately useful.

**Independent Test**: analyze one synthetic film with known color segments and confirm the page
shows those colors in the palette at the right shares, in the right order on the timeline, with
measurements matching the known values.

**Acceptance Scenarios**:

1. **Given** an analyzed film, **When** the owner opens it, **Then** the page shows palette, color
   timeline, metric curves, hue distribution, moods, vocabulary colors, representative frames, and
   key measurements.
2. **Given** any number on the page, **When** the owner hovers or taps it, **Then** its definition,
   unit and how to read it are shown.
3. **Given** the color timeline, **When** the owner points at a moment, **Then** the time, the
   colors present, and the nearest frame are shown.
4. **Given** a film with letterbox bars and end credits, **When** it is analyzed, **Then** bars do
   not contribute to any measurement and credits are excluded from film-level summaries (and the
   page says so).
5. **Given** a film with missing or wrong title, year, director or collection, **When** the owner
   edits them, **Then** the edit persists, is never overwritten by automatic sources, and groups
   update.

---

### User Story 4 - Compare films and seasons side by side (Priority: P2)

The owner selects two or more titles (from the library, a group, a series page, or search) and opens
a comparison. Up to 40 titles fit, so two or three whole seasons can be compared. The film picker
offers whole shows and seasons ("The Bear · Season 2 · 10 episodes"). Titles are shown in rows
aligned on normalized runtime (0 to 100%), so color timelines, metric curves and representative
frames line up by position in the story. Each key measurement is shown for all selected titles on a
shared scale with its spread. Palettes are shown side by side, and a pairwise similarity score
indicates how alike each pair looks. When the titles span seasons (or shows), the runtime chart
draws one median line per season in its own color, with the episodes faint behind it. Lines the
owner highlights are kept in the URL.

**Why this priority**: comparison is the main reason the owner wants the tool, but it needs Stories
2 and 3 first.

**Independent Test**: compare a bright synthetic film with a dark one and confirm the dark one is
lower on brightness, their timelines align by percentage, and their similarity is lower than that
of two near-identical films.

**Acceptance Scenarios**:

1. **Given** two to forty analyzed titles, **When** the owner opens a comparison, **Then** each
   appears as a row with color timeline, palette, and frames aligned on runtime percentage.
2. **Given** a comparison, **When** the owner views a measurement, **Then** all titles appear on one
   shared scale with median and P10 to P90 spread.
3. **Given** a comparison that includes a flagged film (for example HDR not tone-mapped), **Then**
   that film is visibly marked as not directly comparable.
4. **Given** a comparison, **When** the owner reloads or reopens its URL, **Then** the same comparison
   opens, with the same highlighted lines.
5. **Given** a series page, **When** the owner chooses "Compare all episodes", a season's Compare
   link, or ticks several seasons, **Then** the comparison opens with those episodes.
6. **Given** titles from several seasons, **When** the owner views *Over the runtime*, **Then** each
   season has one median line in its own color with its episodes faint behind it.

---

### User Story 5 - Follow a franchise, director, or custom group over time (Priority: P2)

The owner works with groups of films: franchises, directors, and custom collections. Groups come
from metadata found next to the films (media-center sidecar files), from folder and file names,
from online matching, and from the owner's own edits. Opening a group shows its **evolution view**:
films in release order with each key measurement as a connected series, palettes and representative
frames per film, and the largest film-to-film shifts called out in words ("Film 3 is 24% darker
than film 2, the largest brightness drop in the series"). Films can be colored by director, so a
change of director is visible against the measurements.

**Why this priority**: this is the "Harry Potter" scenario and the main insight the owner is after.

**Independent Test**: create a group of four synthetic films whose brightness drops sharply at the
third; confirm the evolution view orders them by year, plots the measurement series, and calls out
the drop at film three.

**Acceptance Scenarios**:

1. **Given** films with sidecar metadata naming a collection and director, **When** they are
   discovered, **Then** the franchise and director groups exist without manual work.
2. **Given** a group, **When** the owner opens its evolution view, **Then** films are ordered by
   release year, each measurement is plotted across them, and the largest shifts are called out.
3. **Given** the owner selects several films, **When** they save the selection as a collection,
   **Then** it appears as a group, can be renamed, reordered and deleted, and can be reopened.
4. **Given** a director, **When** the owner opens the director's group, **Then** the view summarizes
   that director's typical look (median measurements and combined palette) and how each film
   deviates from it.

---

### User Story 6 - Follow a TV series season by season (Priority: P2)

Episodes of one show form a series group wherever their files are. A series page has two levels:
**Seasons** (one row per season with its bands, palette, episode count and a season-to-season
chart) and, after picking a season, **Episodes of season N** (the episode view limited to that
season). The level lives in the URL (`/groups/12?season=2`). The film page of an episode shows
`Series › Season 2 › E03` with links. A series with one season opens straight on its episodes. The
library's series card shows the season count and opens the series page. The episode-by-episode
chart covers every season: on the series page it sits under the season-to-season chart with a
divider and label at each season boundary, and on a season page a "Season N | All seasons" switch
shows the whole show with this season highlighted.

**Why this priority**: people think of series by season, and a flat list of episodes hides the
pattern.

**Independent Test**: build a series of two seasons from synthetic episodes; confirm the series page
shows two season rows, the season page lists only its episodes, and the whole-show chart marks the
boundary.

**Acceptance Scenarios**:

1. **Given** a series with several seasons, **When** the owner opens it, **Then** one row per season
   is shown with its bands, palette, episode count, and the median of the chosen measure.
2. **Given** a season row, **When** the owner opens it, **Then** only that season's episodes are
   shown, and the URL holds the season.
3. **Given** an episode's film page, **Then** it shows `Series › Season › Episode` as links.
4. **Given** a series with one season, **When** the owner opens it, **Then** the episodes show
   directly.
5. **Given** the episode chart, **Then** every season is drawn with a divider and label at each
   season boundary.

---

### User Story 7 - Standard titles, years and directors, and series metadata (Priority: P2)

With the opt-in **Match titles online** setting, or the **Find match** control on a film or series,
Chiaro checks titles against Wikidata and fills in the standard title, original title, year and
directors. A film is matched automatically only when exactly one candidate fits both title and year
clearly; otherwise the owner picks from candidates on the film page. A series is matched as a
whole: the show's record first, then its seasons and episodes. Each episode gets its episode title,
air year and directors (from the episode's own record where it exists, else the show's directors or
creators), so the series appears under *Directors*. A show is matched only against shows with the
same title; same-named shows that are close in fame are settled by which one lists the library's
(season, episode) pairs; an unclear match is left to the owner, with candidates on the series page.
Owner edits and sidecar values always win. Only the title (and year) is sent; nothing else leaves
the machine.

**Why this priority**: file names are messy and a well-known series arrives with no year and no
director otherwise; it improves groups but nothing depends on it.

**Independent Test**: with recorded Wikidata answers (no network in tests), a film with one exact
title and year candidate is matched automatically, an ambiguous one is not, and a series gets its
episode titles, years and directors.

**Acceptance Scenarios**:

1. **Given** the setting is off, **When** films are scanned, **Then** no network call is made.
2. **Given** the setting is on and one candidate fits title and year, **Then** the film takes the
   standard title, year and directors and shows where they came from.
3. **Given** several close candidates, **Then** the film is left unmatched and the owner can pick one
   on the film page, or forget a match.
4. **Given** a series whose show title has one clear match, **Then** every episode gets its
   episode title, air year and directors.
5. **Given** two same-named shows that are close in fame, **Then** the one whose episode list covers
   at least 80% of the library's (season, episode) pairs, and strictly more than the other, is
   chosen; otherwise the series is left for the owner.
6. **Given** a value edited by the owner or read from a sidecar file, **Then** a match never
   replaces it.

---

### User Story 8 - Share a palette, a chart, or a whole set of cards (Priority: P2)

The film page shows a palette sized by share. **Share** opens a dialog that renders cards naming the
film (title, year, director) with a frame, swatches with hex codes and the color strip, in post,
story and wide sizes, dark or light. Panels with charts have their own Share control that opens the
dialog with that card preselected and the page's other cards available to tick:

- Film: Palette, Frames, Barcode, Personality, In numbers, *Measurements* (each measure as a value
  on its fixed range with the film's P10 to P90 spread, in words such as "darker", "warmer"),
  *Shot pacing* (cut density across the runtime, shot count, median shot length), *Color across the
  film* (the barcode plus the brightness arc).
- Compare: *Over the runtime* (the chosen measure, one line per film, aligned on the share of
  runtime; lines highlighted in the chart are the ones colored on the card) and *Measurements on a
  shared scale*.
- Series and groups: *Episode by episode* or *Film by film* (the chosen measure across members,
  colored by season for a series and by director otherwise, across every season) and *Season by
  season*.
- Patterns: the current scatter with its reading.
- Library: *My library in numbers* (count, total hours, and superlatives such as the darkest film,
  the most colorful and the fastest cutting, each with its value).

The owner ticks several cards, and optionally several sizes, then downloads them as one `.zip` (one
PNG each, numbered in the order shown so they work as a carousel), or copies them as one stitched
sheet. One card ticked behaves as a plain PNG. Every card shows each frame whole, at its own aspect
ratio; when space is short the frame shrinks and is centered. Cards are drawn in the browser and
nothing is uploaded.

**Why this priority**: the charts people most want to show off need to leave the app readable, one
at a time or as a set.

**Independent Test**: unit-test the frame-fit math and the zip writer; open the dialog on a film
and download two cards in two sizes as a zip of four numbered PNGs.

**Acceptance Scenarios**:

1. **Given** a film page, **When** the owner opens Share, **Then** a preview, the cards as
   thumbnails with a check each, sizes as multi-select chips, the background, and one summary line
   ("3 cards × 2 sizes = 6 images") appear above Download, Copy and Share.
2. **Given** several cards ticked, **When** the owner downloads, **Then** one `.zip` holds one PNG
   per card and size, numbered in order.
3. **Given** a frame of any aspect ratio, **Then** the card shows it whole; only a frame narrower
   than 1:1 in a strip of tiles may lose at most 10% from each side.
4. **Given** a panel with a chart, **When** the owner uses its Share control, **Then** the dialog
   opens with that card preselected.
5. **Given** lines highlighted in *Over the runtime*, **Then** the card colors exactly those lines in
   the chart's colors; with none highlighted, it draws grey lines and the median (or the season
   medians).
6. **Given** any card, **Then** it follows the chart rules: one y-axis, text in ink colors, at most 3
   categorical colors plus "other".

---

### User Story 9 - Discover patterns across the whole collection (Priority: P3)

The owner explores the collection as a whole: a **style map** places every film and every TV show so
that titles that look alike sit near each other, colorable by director, decade or group; a
**Patterns** view plots a measure against release year or against another measure ("do darker
titles cut faster?"), colored by show, director or decade, with one dot per episode or per show, a
fit line, and one sentence on how strong the link is; each film has a **distinctiveness** score (how
far its look is from the collection's typical film) and a list of look-alikes. The owner can filter
the collection by measurement ranges (for example "dark and cool films") and by metadata. Patterns
puts a measure on the x axis by default when the titles span less than five years.

**Why this priority**: high insight value, but it depends on a reasonably sized analyzed collection.

**Independent Test**: with six synthetic films in two visually distinct families, confirm the style
map separates the families, each film's look-alikes come from its own family, and filtering by
brightness returns the expected subset.

**Acceptance Scenarios**:

1. **Given** at least four analyzed titles, **When** the owner opens the style map, **Then** each
   title is a point (with its palette), similar titles are close, and points can be colored by
   director, decade, or group. A show is one point whose look is the mean of its episodes, and can
   be expanded into its episodes.
2. **Given** a film, **When** the owner asks for look-alikes, **Then** the most similar films are
   listed with a similarity score.
3. **Given** the library, **When** the owner filters by measurement range and metadata, **Then** the
   grid shows only matching films, and the filter is reflected in the URL.
4. **Given** films across several decades, **When** the owner opens Patterns with release year on
   x, **Then** each measure is plotted against year with decade bands and a fit line.
5. **Given** Patterns with another measure on x, **Then** the dots are colored by show, director or
   decade and a sentence states how strong the link is.

---

### User Story 10 - Progressive depth: fast survey first, deep analysis later (Priority: P3)

Analysis happens in two tiers. A fast **survey** makes a film explorable within seconds to a minute
by sampling the picture sparsely. A **deep** pass later samples densely, detects shot changes (so
cutting rate and shot length become available), and refines all measurements. The owner can see
which tier each film has, prioritize films, re-analyze, pause and resume the queue, retry failures,
and choose whether deep analysis runs automatically.

**Why this priority**: it makes large collections usable quickly. Survey alone covers Stories 2 to 9.

**Independent Test**: analyze a synthetic film with known cut times; after survey it shows
measurements but no cutting rate; after deep analysis cutting rate appears and detected cuts match
the known times within tolerance.

**Acceptance Scenarios**:

1. **Given** a newly discovered film, **When** analysis starts, **Then** survey results appear before
   any deep analysis begins for the queue.
2. **Given** a film with deep results, **When** viewing it, **Then** shot-based measures appear and
   the page indicates the deep tier.
3. **Given** the queue, **When** the owner prioritizes a film, **Then** it is analyzed next.

---

### User Story 11 - Try Chiaro without films (Priority: P3)

`make demo` builds a small synthetic library and opens the dashboard on its own catalog. The library
is added and analysis starts with no further commands.

**Why this priority**: a way to see the product, and the fixture the browser checks use.

**Independent Test**: on a clean checkout, `make demo` opens a dashboard on which six films finish
analyzing within about a minute.

**Acceptance Scenarios**:

1. **Given** a clean checkout, **When** the owner runs `make demo`, **Then** six films, a franchise
   with a brightness drop at part three, and decoy files that must be ignored appear, analyzed in
   the demo's own data folder.

---

### User Story 12 - Know where Chiaro keeps its data (Priority: P3)

The Status page shows where the data folder is, how it was chosen, how big each part is (database,
analyses, stills), which parts can be deleted because Chiaro makes them again, and which sources
are watched. It states that films are only read. On a local server a button opens the folder in the
system file manager.

**Why this priority**: trust: the owner can see what Chiaro stores and that it never touches films.

**Independent Test**: open Status and confirm the part sizes add up to the total and the reveal
button is absent for a remote server.

**Acceptance Scenarios**:

1. **Given** the Status page, **Then** it lists the data folder, how it was chosen, its parts with
   sizes and whether each can be recreated, and the watched sources.
2. **Given** a server that accepts remote connections, **Then** opening the folder is refused.

---

### Edge Cases

- Same film present as several files (editions, resolutions): each file is analyzed; the film shows
  one primary file (highest resolution, then largest) and lists alternates; comparisons use the
  primary.
- Extras, trailers, samples in the folder: files below a minimum length (default 40 minutes), files
  in extras folders, hidden files, and files named like samples or trailers are skipped, listed as
  ignored with the reason, and can be included. Episodes and hand-picked single files are exempt
  from the length rule.
- File modified in place (re-encoded, replaced): its content fingerprint changes, and the old
  results are replaced on re-analysis.
- External drive unplugged during analysis: the in-flight job fails as "media unavailable" and is
  retried when the file is back; nothing is deleted.
- HDR (PQ/HLG) sources: flagged; measured after tone mapping to SDR (approximate), and flagged for
  comparison with caution.
- Black-and-white films: flagged monochrome; hue-based measures show "not applicable" rather than
  noise.
- Anamorphic or non-square pixels, rotated video, variable frame rate, interlaced sources: frames are
  displayed and measured with correct geometry and timing.
- Very long films (4h+) and very large files: memory stays bounded; progress remains visible.
- Corrupt files or unsupported codecs: readable error, retry available, queue continues.
- The folder dialog is open while the owner closes the tab: the request waits up to 10 minutes and
  then gives up. Nothing is added.
- Network drives with thousands of entries: listing stops at 500 folders and counting stops after
  2,000 entries, so a slow drive cannot hang the page. Hidden folders and files are not listed. A
  folder the owner may not read gives a readable "no permission" error.
- A source removed from the configuration: its films stay, marked offline, with results retained
  until the owner chooses to forget them.
- Two films with identical titles (remakes): disambiguated by year.
- A series with no season information, or episodes missing from a season: seasons are built from the
  episodes that exist.
- Wikidata unreachable or slow: matching reports the error and retries later; the rest of the app is
  unaffected.
- A frame narrower or wider than its box on a share card: it shrinks to fit and is centered.

## Requirements *(mandatory)*

### Functional Requirements

**Start and operation**

- **FR-001**: A single command (`make`) MUST take a fresh clone to a running dashboard, installing
  and building only what is missing or stale.
- **FR-002**: Missing prerequisites (uv, FFmpeg, and Node, needed only to build the web app) MUST be
  reported with an install hint before any work starts.
- **FR-003**: `chiaro` with no subcommand MUST start the dashboard.
- **FR-004**: Starting a second instance on a busy port MUST open the running one (same data
  directory) or explain the conflict. It MUST never crash with a traceback.
- **FR-005**: The application MUST run locally, open in a browser, work offline, and listen on
  localhost only unless the owner passes `--allow-remote`.
- **FR-006**: The application MUST NOT write inside library folders. All state lives in the data
  directory.
- **FR-007**: The application MUST show analysis progress, throughput, errors, and where its data
  lives, in a status view.
- **FR-008**: The demo MUST start analyzing with one command.

**Library and discovery**

- **FR-009**: The owner MUST be able to add, list, and remove sources: folders (scanned recursively
  and watched) and single video files, any number at once.
- **FR-010**: The web app MUST let the owner add folders and film files without typing a path, in an
  in-app browser that can also hand over to the system dialog where one exists. Adding MUST start a
  scan immediately and offer a review of what was found.
- **FR-011**: Folder listing MUST be read-only and show only folder names, video file names and
  counts. It MUST be disabled when the server accepts remote connections.
- **FR-012**: Adding a path that is already watched MUST say so; adding a folder MUST take over
  sources inside it; a hand-picked video that was ignored MUST be included.
- **FR-013**: The system MUST discover video files recursively in folder sources, by file extension,
  ignoring hidden folders and system files.
- **FR-014**: The system MUST identify each file by a content fingerprint that is stable across
  renames and moves and changes when content changes.
- **FR-015**: The system MUST derive title and year from sidecar metadata when present, else from
  folder and file names (stripping release-group tokens), and MUST record the source of each field.
- **FR-016**: The system MUST read director(s), collection/franchise, genres and original title from
  media-center sidecar metadata when present.
- **FR-017**: The owner MUST be able to edit title, original title, year, directors, and
  collections; owner edits MUST take precedence over automatic sources permanently.
- **FR-018**: Files named like `Show.S01E02` MUST be kept as episodes titled "Show S01E02", exempt
  from the minimum length, with season and episode recorded and grouped by show.
- **FR-019**: Rescans MUST happen on demand and periodically while running. Files that disappear
  MUST be marked offline, never deleted. Removing a source MUST keep its films and analyses unless
  the owner asks to forget them. A moved file MUST reconnect by fingerprint when its new location is
  added from anywhere.
- **FR-020**: Files below a minimum length (except episodes and single hand-picked files), files in
  extras folders, hidden files, unreadable files and files matching sample or trailer patterns MUST
  be ignored with a stated reason. The rules MUST be re-applied on every scan, and the owner MUST be
  able to include an ignored video, or leave a video out, with the choice kept across scans.

**Analysis**

- **FR-021**: The system MUST analyze discovered films in the background, without blocking the
  dashboard, using a persistent queue that resumes after restart.
- **FR-022**: The system MUST detect and exclude letterbox/pillarbox bars from all measurements.
- **FR-023**: The system MUST detect black frames and end credits and exclude them from film-level
  summaries, recording what was excluded.
- **FR-024**: The system MUST measure, per sampled moment and per film: brightness, contrast, tonal
  range, shadow share, highlight share, colorfulness, saturation (chroma), warmth (warm to cool),
  tint (green to magenta), teal and orange share, and palette diversity, plus a hue distribution,
  using a perceptual color space.
- **FR-025**: The system MUST describe each film's colors with a fixed, collection-independent color
  vocabulary (a shared histogram), a dominant palette for display, and a few recurring color moods.
- **FR-026**: The system MUST summarize each film along normalized runtime (fixed number of bins) so
  films of any length can be aligned.
- **FR-027**: The system MUST select representative frames spread across the runtime and store them
  as still images, with a scrub sprite for hover previews.
- **FR-028**: The system MUST provide a fast survey tier and a deep tier; the deep tier MUST add shot
  detection (cut times, median shot length, cuts per minute).
- **FR-029**: Every result MUST record analyzer tier and version; results from an outdated analyzer
  version MUST be marked stale and re-queued.
- **FR-030**: The system MUST flag HDR, monochrome, letterboxed, pillarboxed, few-sample, credits and
  failed analyses on the film.
- **FR-031**: Analysis concurrency MUST be configurable; the owner MUST be able to pause, resume,
  prioritize, re-analyze, and retry analysis.

**Exploration and comparison**

- **FR-032**: The library view MUST show all films with palette, color strip, representative frame,
  title/year, status, and allow sorting by title, year, date added or analyzed, and any measurement,
  and filtering by text, metadata, status, flag, and measurement ranges.
- **FR-033**: The film view MUST show the elements described in User Story 3.
- **FR-034**: The comparison view MUST align 2 to 40 titles on normalized runtime and show
  shared-scale measurements with spread, palettes, frames, and pairwise similarity. The title picker
  MUST offer whole shows and seasons.
- **FR-035**: Groups MUST exist for franchises/collections, directors, and owner-defined
  collections; each group MUST have an evolution view ordered by release year (series: by season and
  episode) with shift callouts.
- **FR-036**: The system MUST compute a visual similarity between any two analyzed films from their
  collection-independent descriptors, list look-alikes per film, and give each film a distinctiveness
  score relative to the collection.
- **FR-037**: The system MUST provide a style map placing films and shows by visual similarity, and
  a Patterns view of a measure against release year or against another measure, with a least-squares
  fit computed at query time.
- **FR-038**: Every measurement shown MUST have an accessible definition (name, meaning, unit,
  direction).
- **FR-039**: Views MUST be addressable by URL (film, comparison selection and highlighted lines,
  group and season, filters, Patterns axes).
- **FR-040**: The owner MUST be able to export a film's data (JSON/CSV).

**Series**

- **FR-041**: A series page MUST offer two levels, Seasons and Episodes of season N, held in the
  URL; a series with one season MUST open on its episodes.
- **FR-042**: Season summaries MUST be aggregates computed at query time from stored per-film values.
  Nothing stored on a film may depend on other films.
- **FR-043**: The episode-by-episode chart MUST cover every season, with a divider and label at each
  season boundary, and a switch on season pages between one season and all seasons.
- **FR-044**: Over-the-runtime charts MUST draw one median line per season when titles span seasons
  or shows.

**Online matching**

- **FR-045**: Matching MUST be opt-in (setting, or an explicit Find match action), send titles only
  (no paths, files or analysis), use a generic User-Agent, and never run in tests against the
  network.
- **FR-046**: Matched values MUST be stored as an online source that replaces names guessed from
  files and folders and never replaces sidecar values or owner edits.
- **FR-047**: A film MUST be applied automatically only when exactly one candidate fits title and
  year; otherwise the owner chooses. A series MUST be matched as a whole, with episode titles, air
  years and directors, and unclear matches left for the owner.
- **FR-048**: The owner MUST be able to forget a match.

**Sharing**

- **FR-049**: Palette, chart and library cards MUST be drawn in the browser in post, story and wide
  sizes, dark or light, naming the film; nothing is uploaded.
- **FR-050**: The share dialog MUST let the owner tick several cards and sizes and download them as
  one `.zip` (a zip writer without a new runtime dependency), or copy them as one stitched image.
- **FR-051**: Cards MUST show each frame whole, at its own aspect ratio. A frame narrower than 1:1 in
  a strip of tiles MAY lose at most 10% from each side.
- **FR-052**: Highlighted lines in the compare runtime chart MUST be kept in the URL and colored on
  its card.

### Key Entities

- **Source (library)**: a folder or a single video file the owner added; has a path, kind, enabled
  flag, last scan time.
- **Media file**: one video file; has path (current), size, content fingerprint, technical
  properties (duration, resolution, frame rate, color transfer/primaries), presence (online/offline),
  ignore reason. Belongs to one film.
- **Film**: the work, or one episode of a series; has title, year, original title, season and episode
  (episodes), episode title, directors, collections, genres, an online record id, a primary media
  file, and the provenance of each field (filename, folder, online, sidecar, owner).
- **Person**: a director; linked to films.
- **Collection (group)**: a franchise or series, a director's filmography, or an owner-defined set;
  has ordered member films; a series has an online record id.
- **Season**: an aggregate over the episodes of a series with the same season number, computed at
  query time.
- **Analysis**: one run of one analyzer version and tier on one media file; status, timing, errors.
- **Measurement**: a named, defined metric with film-level value and spread, produced by an analysis.
- **Film profile**: the collection-independent description of a film: color vocabulary histogram,
  palette, normalized-runtime series, moods, representative frames, flags.
- **Metric definition**: key, name, definition, unit, range, direction, producing tier.
- **Job**: queued work (survey or deep analysis) with priority, status, attempts.
- **Share card**: a picture drawn in the browser from data the page already holds.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After adding a folder, every eligible film appears in the library within 10 seconds per
  1,000 files scanned.
- **SC-002**: A newly discovered feature-length film becomes explorable (survey tier) within 60
  seconds when the queue is otherwise idle, on a current laptop.
- **SC-003**: A 200-film collection is fully surveyed within 2 hours on a current laptop without
  making the dashboard unresponsive.
- **SC-004**: Restarting the application loses at most the in-progress film's work; re-scanning an
  unchanged library triggers zero re-analysis.
- **SC-005**: Library, comparison, group, and style-map views load in under 1 second for a
  2,000-film collection.
- **SC-006**: Starting from the library, the owner can answer "which installment of this franchise is
  darkest, and by how much" in under 30 seconds.
- **SC-007**: On synthetic ground-truth films, measurements are within stated tolerances: dominant
  colors within ΔE(OKLab) 0.03, brightness within 0.02, detected cuts within 0.5 s, letterbox bars
  within 2% of frame height.
- **SC-008**: 100% of numbers shown in the interface have a reachable definition.
- **SC-009**: From a fresh clone with prerequisites installed, the dashboard is reachable after one
  command, and a repeated `make` reaches it in under 3 seconds.
- **SC-010**: First films appear in the library within 10 seconds of choosing a folder (survey
  analysis continues in the background), and no step of the documented first run requires typing a
  filesystem path.
- **SC-011**: A series of any size is browsable by season in two clicks from the library.
- **SC-012**: 100% of share cards show every frame whole, except the stated 10% trim on narrow tiles.
- **SC-013**: With matching on, a series with one clear Wikidata match gets episode titles, air years
  and directors for every episode Wikidata knows, with no further action.

## Assumptions

- Single owner on one machine; no accounts or multi-user access control. The server listens on
  localhost only.
- The collection is mostly feature films; TV series are supported as episodes grouped by show.
- FFmpeg is installed on the machine (the application checks and explains if it is missing).
- Sidecar metadata follows the common media-center NFO convention (title, year, director, set).
  Online matching is an opt-in provider (Wikidata), behind the same source layering.
- Measurements describe the specific file (release, grade, encode) on disk; differences between
  releases of the same film are expected and not corrected.
- "Release order" for evolution views uses the release year, then title, unless the owner reorders a
  custom collection; a series is ordered by season and episode.
- Default minimum length for a film is 40 minutes; deep analysis runs automatically after all
  survey work is done.
- Out of scope: animated or video exports, uploading anywhere, editing season structure by hand.

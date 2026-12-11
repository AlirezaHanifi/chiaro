"""Standard titles, years and directors from Wikidata (opt-in; the only network access Chiaro has).

File names are messy ("The.Brutalist.2024.1080p", "Brutalist, The"), so the same film can get
different titles and years. Matching a film to its Wikidata item gives one canonical English title,
the original title, the release year and the directors, plus a stable id ("wikidata:Q…").

Privacy: only a film's title (and nothing else: no paths, no files, no analysis) is sent to
wikidata.org, and only when the owner asks: the "Match titles online" setting, or the Find-match
control on a film. Wikidata is free, needs no account or key, and its data is CC0.

Matched values are stored with source "online": they replace names guessed from files and
folders, but never values from an NFO file or edited by the owner.

Series. A show (the franchise group whose members are all episodes) is matched as a whole, by its
title only. File names rarely carry a year for a show, so the film rule (exact title + exact year) does
not apply. A series candidate is accepted when its normalized title equals the query (title, original
title or alias) AND it clearly leads the other series with that name: it is the only one, or it has
at least SERIES_FAME_RATIO (3x) the sitelinks (Wikipedia and sister-project pages) of the runner-up.
Series whose title merely contains the query ("Masha and the Bear" for "The Bear") do not compete.
When two to four same-named shows are too close to call ("The Office" US and UK), `pick_by_episodes`
settles it by which show's episode list covers the (season, episode) pairs in the library: the winner
must cover at least EPISODE_COVERAGE (80%) of them and strictly more than every other candidate.
Anything still unclear is left for the owner (Find match on the series page). The episodes come
from the show's seasons (P527 "has part", ordinal in the P1545 qualifier) and their episodes (P527 again);
when a show has no season items, from episode items that name the show (full-text search
`haswbstatement:P179=Q…`) with their season (P4908) and ordinal. Each episode gives its title (label),
air year (P577) and directors (P57); an episode with no director takes the show's, then the show's
creators (P170). Items that name another series in P179 are ignored: Wikidata mixes them up.
"""

from __future__ import annotations

import json
import re
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import asdict, dataclass, field

from chiaro import __version__
from chiaro.db import Tx
from chiaro.library.naming import normalize

from . import metadata

API = "https://www.wikidata.org/w/api.php"
USER_AGENT = f"Chiaro/{__version__} (local film catalog)"
TIMEOUT_S = 12

# Instance-of (P31) values that make an item a film or a series.
FILM_TYPES = {
    "Q11424",  # film
    "Q24869",  # feature film
    "Q506240",  # television film
    "Q202866",  # animated film
    "Q229390",  # 3D film
    "Q93204",  # documentary film
    "Q24862",  # short film
    "Q17517379",  # animated short film
    "Q20650540",  # fiction film
}
SERIES_TYPES = {"Q5398426", "Q1259759", "Q526877", "Q117467246", "Q581714", "Q63952888"}

SERIES_FAME_RATIO = 3  # a show is "the famous one" with 3x the sitelinks of the next series
EXACT_TITLE = 70  # score of an exact title with no year known (60 + 10)
ACCEPT_SCORE = 90  # auto-match only on the exact title and the exact year...
CLEAR_LEAD = 5  # ...and only when no other record comes as close
EPISODE_COVERAGE = 0.8  # series tiebreak: the winner has at least this share of the local episodes
MAX_TIED_SERIES = 4  # ...and is only tried when at most this many same-named shows compete


class OnlineError(RuntimeError):
    pass


@dataclass
class EpisodeInfo:
    title: str
    year: int | None = None
    directors: list[str] = field(default_factory=list)


@dataclass
class Candidate:
    id: str  # "wikidata:Q47703"
    title: str
    original_title: str | None
    year: int | None
    directors: list[str] = field(default_factory=list)
    description: str = ""
    kind: str = "film"  # film | series
    score: int = 0
    sitelinks: int = 0  # series only: how many wiki pages name it (fame, for the series tiebreak)

    @property
    def url(self) -> str:
        return "https://www.wikidata.org/wiki/" + self.id.split(":", 1)[1]

    def to_dict(self) -> dict:
        return {**asdict(self), "url": self.url}


def _get(params: dict, attempts: int = 4) -> dict:
    """One API call; waits and retries when Wikidata asks clients to slow down (HTTP 429/503)."""

    url = API + "?" + urllib.parse.urlencode({**params, "format": "json", "maxlag": 5})
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
                body = json.loads(r.read())
            if body.get("error", {}).get("code") != "maxlag":
                return body
            wait = 5.0
        except urllib.error.HTTPError as exc:
            if exc.code not in (429, 503) or attempt == attempts - 1:
                raise OnlineError(f"Wikidata answered {exc.code}") from exc
            wait = float(exc.headers.get("Retry-After") or 2 ** (attempt + 1))
        except OSError as exc:
            raise OnlineError(f"could not reach Wikidata: {exc}") from exc
        time.sleep(min(wait, 30.0))
    raise OnlineError("Wikidata is busy; try again later")


def _claim_ids(entity: dict, prop: str) -> list[str]:
    out = []
    for c in entity.get("claims", {}).get(prop, []):
        v = c.get("mainsnak", {}).get("datavalue", {}).get("value")
        if isinstance(v, dict) and "id" in v:
            out.append(v["id"])
    return out


def _claim_year(entity: dict, *props: str) -> int | None:
    years = []
    for prop in props:
        for c in entity.get("claims", {}).get(prop, []):
            v = c.get("mainsnak", {}).get("datavalue", {}).get("value")
            m = re.match(r"[+]?(\d{4})", v.get("time", "")) if isinstance(v, dict) else None
            if m:
                years.append(int(m.group(1)))
        if years:
            return min(years)
    return None


def _original_title(entity: dict) -> str | None:
    for c in entity.get("claims", {}).get("P1476", []):
        v = c.get("mainsnak", {}).get("datavalue", {}).get("value")
        if isinstance(v, dict) and v.get("text"):
            return v["text"]
    return None


def _label(entity: dict) -> str | None:
    labels = entity.get("labels", {})
    for lang in ("en", "mul"):
        if lang in labels:
            return labels[lang]["value"]
    return next((v["value"] for v in labels.values()), None)


def score(c: Candidate, title: str, year: int | None, aliases: list[str]) -> int:
    key = normalize(title)
    names = {normalize(c.title), normalize(c.original_title or ""), *(normalize(a) for a in aliases)}
    s = 0
    if key and key in names:
        s += 60
    elif key and any(key in n or n in key for n in names if n):
        s += 30
    if year and c.year:
        # Release years differ by country and festival, so one year off still counts.
        s += 30 if c.year == year else 25 if abs(c.year - year) == 1 else -30
    elif not year:
        s += 10
    if c.directors:
        # A film record names its director; same-titled soundtracks or mislabelled items rarely do.
        s += 5
    return s


def _names(ids: list[str]) -> dict[str, str]:
    """English labels of items (people), 50 ids per call."""
    names: dict[str, str] = {}
    for i in range(0, len(ids), 50):
        people = _get({"action": "wbgetentities", "ids": "|".join(ids[i : i + 50]), "languages": "en|mul",
                       "props": "labels"}).get("entities", {})  # fmt: skip
        names.update({k: _label(v) or "" for k, v in people.items()})
    return names


def search(title: str, year: int | None = None, kind: str = "film", limit: int = 6) -> list[Candidate]:
    """Wikidata items that are films (or series), best match first."""
    wanted = SERIES_TYPES if kind == "series" else FILM_TYPES
    # Full-text search restricted to films (or series) finds "Heat (1995)" among many "Heat" items;
    # the label search adds items whose type is recorded with a rarer class.
    typed = "|".join(f"P31={q}" for q in sorted(wanted))
    hits = _get({"action": "query", "list": "search", "srsearch": f"{title} haswbstatement:{typed}",
                 "srlimit": 30, "srnamespace": 0}).get("query", {}).get("search", [])  # fmt: skip
    ids = [h["title"] for h in hits]
    labels = _get({"action": "wbsearchentities", "search": title, "language": "en", "uselang": "en",
                   "type": "item", "limit": 10}).get("search", [])  # fmt: skip
    ids += [h["id"] for h in labels if h["id"] not in ids]
    ids = ids[:40]
    if not ids:
        return []
    entities = _get({"action": "wbgetentities", "ids": "|".join(ids), "languages": "en|mul",
                     "props": "labels|aliases|descriptions|claims" + ("|sitelinks" if kind == "series" else "")}
                    ).get("entities", {})  # fmt: skip
    found: list[tuple[Candidate, list[str], list[str]]] = []
    for qid in ids:
        e = entities.get(qid) or {}
        types = set(_claim_ids(e, "P31"))
        desc = e.get("descriptions", {}).get("en", {}).get("value", "")
        is_kind = bool(types & wanted) or (
            kind == "film"
            and re.search(r"\bfilm\b", desc)
            and "series" not in desc
            and "festival" not in desc
        )
        label = _label(e)
        if not is_kind or not label:
            continue
        year_props = ("P580", "P577") if kind == "series" else ("P577",)
        cand = Candidate(f"wikidata:{qid}", label, _original_title(e), _claim_year(e, *year_props),
                         description=desc, kind=kind, sitelinks=len(e.get("sitelinks", {})))  # fmt: skip
        aliases = [a["value"] for a in e.get("aliases", {}).get("en", [])]
        # A show lists its directors (P57) or, failing that, its creators (P170).
        people = _claim_ids(e, "P57") or (_claim_ids(e, "P170") if kind == "series" else [])
        found.append((cand, aliases, people))
    names = _names(sorted({d for _, _, ds in found for d in ds}))
    out = []
    for cand, aliases, ds in found:
        cand.directors = [names[d] for d in ds if names.get(d)]
        cand.score = score(cand, title, year, aliases)
        out.append(cand)
    out.sort(key=lambda c: -c.score)
    return out[:limit]


def best(cands: list[Candidate]) -> Candidate | None:
    """The candidate to accept without asking: exact title and year, clearly ahead of the rest."""
    ranked = sorted(cands, key=lambda c: -c.score)
    if not ranked or ranked[0].score < ACCEPT_SCORE:
        return None
    if len(ranked) > 1 and ranked[0].score - ranked[1].score < CLEAR_LEAD:
        return None
    return ranked[0]


def search_series(title: str, limit: int = 6) -> list[Candidate]:
    """Wikidata TV series with this title, the likeliest first (exact title, then the most sitelinks)."""
    cands = search(title, None, kind="series", limit=40)
    cands.sort(key=lambda c: (-c.score, -c.sitelinks))
    return cands[:limit]


def best_series(cands: list[Candidate]) -> Candidate | None:
    """The show to accept without asking (see the module docstring)."""
    exact = sorted((c for c in cands if c.score >= EXACT_TITLE), key=lambda c: -c.sitelinks)
    if not exact:
        return None
    lead = exact[0]
    # Only shows with the same name compete: "Masha and the Bear" being better known than "The Bear"
    # says nothing about which "The Bear" is meant.
    runner_up = max((c.sitelinks for c in exact[1:]), default=0)
    if runner_up and lead.sitelinks < SERIES_FAME_RATIO * runner_up:
        return None
    return lead


def pick_by_episodes(
    cands: list[Candidate],
    local_keys: set[tuple[int, int]],
    fetch=None,
) -> tuple[Candidate, dict[tuple[int, int], EpisodeInfo]] | None:
    """Settle a close call between same-named shows by which has the library's episodes.

    `local_keys` are the (season, episode) pairs in the library. Among the exact-title candidates
    (2 to MAX_TIED_SERIES of them) the show whose episode list covers the most of them wins, if it
    covers at least EPISODE_COVERAGE of them and strictly more than every other. Returns the winner
    with its fetched episodes (so they are not fetched twice), or None when still unsure.
    """
    exact = [c for c in cands if c.score >= EXACT_TITLE]
    if not local_keys or not 2 <= len(exact) <= MAX_TIED_SERIES:
        return None
    fetch = fetch or series_episodes
    fetched = [(c, fetch(c.id.split(":", 1)[1])) for c in exact]
    covered = sorted(((len(local_keys & set(eps)), i) for i, (_, eps) in enumerate(fetched)), reverse=True)
    top, runner_up = covered[0][0], covered[1][0]
    if top < EPISODE_COVERAGE * len(local_keys) or top <= runner_up:
        return None
    return fetched[covered[0][1]]


def resolve_series(
    cands: list[Candidate], local_keys: set[tuple[int, int]], fetch=None
) -> tuple[Candidate, dict[tuple[int, int], EpisodeInfo]] | None:
    """The show to accept without asking and its episodes: `best_series`, else `pick_by_episodes`."""
    fetch = fetch or series_episodes
    lead = best_series(cands)
    if lead:
        return lead, fetch(lead.id.split(":", 1)[1])
    return pick_by_episodes(cands, local_keys, fetch)


def local_episode_keys(conn: sqlite3.Connection, group_id: int) -> set[tuple[int, int]]:
    """The (season, episode) pairs of a show's episodes in the library."""
    return {
        (r["season"], r["episode"])
        for r in conn.execute(
            """SELECT f.season, f.episode FROM group_members gm JOIN films f ON f.id = gm.film_id
               WHERE gm.group_id = ? AND f.episode IS NOT NULL AND f.season IS NOT NULL""",
            (group_id,),
        )
    }


def _qualifier(claim: dict, prop: str) -> str | None:
    for q in claim.get("qualifiers", {}).get(prop, []):
        v = q.get("datavalue", {}).get("value")
        if isinstance(v, str):
            return v
    return None


def _ordinal(text: str | None) -> int | None:
    m = re.match(r"\s*(\d+)", text or "")
    return int(m.group(1)) if m else None


def _entities(ids: list[str], props: str = "labels|claims") -> dict[str, dict]:
    out: dict[str, dict] = {}
    for i in range(0, len(ids), 50):
        out.update(_get({"action": "wbgetentities", "ids": "|".join(ids[i : i + 50]), "languages": "en|mul",
                         "props": props}).get("entities", {}))  # fmt: skip
    return out


def series_episodes(qid: str) -> dict[tuple[int, int], EpisodeInfo]:
    """Episodes of a show, keyed by (season, episode); {} when Wikidata lists none.

    `qid` is the bare id ("Q101096725"). Seasons come from the show's P527 parts, episodes from each
    season's P527 parts; the fallback is a search for items that are "part of the series" (P179).
    """
    show = _entities([qid], "claims").get(qid) or {}
    seasons: dict[str, int] = {}  # season item → season number
    for c in show.get("claims", {}).get("P527", []):
        v = c.get("mainsnak", {}).get("datavalue", {}).get("value")
        n = _ordinal(_qualifier(c, "P1545"))
        if isinstance(v, dict) and "id" in v and n is not None:
            seasons[v["id"]] = n
    raw: dict[str, tuple[int | None, int | None]] = {}  # episode item → (season, ordinal)
    if seasons:
        for sid, sentity in _entities(list(seasons)).items():
            for c in sentity.get("claims", {}).get("P527", []):
                v = c.get("mainsnak", {}).get("datavalue", {}).get("value")
                if isinstance(v, dict) and "id" in v:
                    raw[v["id"]] = (seasons[sid], _ordinal(_qualifier(c, "P1545")))
    if not raw:
        hits = _get({"action": "query", "list": "search", "srsearch": f"haswbstatement:P179={qid}",
                     "srlimit": 500, "srnamespace": 0}).get("query", {}).get("search", [])  # fmt: skip
        raw = {h["title"]: (None, None) for h in hits}
    entities = _entities(list(raw))
    if not seasons:  # fallback: season items are only named by each episode's P4908
        items = sorted({i for e in entities.values() for i in _claim_ids(e, "P4908")})
        for sid, sentity in _entities(items, "claims").items():
            for c in sentity.get("claims", {}).get("P179", []):
                if c.get("mainsnak", {}).get("datavalue", {}).get("value", {}).get("id") == qid:
                    n = _ordinal(_qualifier(c, "P1545"))
                    if n is not None:
                        seasons[sid] = n
    episodes: dict[tuple[int, int], tuple[EpisodeInfo, list[str]]] = {}
    for item, (season, ordinal) in raw.items():
        e = entities.get(item) or {}
        claims = e.get("claims", {})
        label = _label(e)
        parents = {
            c.get("mainsnak", {}).get("datavalue", {}).get("value", {}).get("id"): c
            for c in claims.get("P179", [])
        }
        if not label or (parents and qid not in parents):
            continue  # unnamed, or an episode of another show filed under this season
        if season is None:  # search fallback: season from P4908 ("season" item), ordinal from P179
            season_item = next(iter(_claim_ids(e, "P4908")), None)
            season = seasons.get(season_item) if season_item else None
            ordinal = _ordinal(_qualifier(parents[qid], "P1545")) if qid in parents else None
        if season is None or ordinal is None:
            continue
        info = EpisodeInfo(label, _claim_year(e, "P577"))
        episodes.setdefault((season, ordinal), (info, _claim_ids(e, "P57")))
    names = _names(sorted({d for _, ds in episodes.values() for d in ds}))
    out = {}
    for key, (info, ds) in episodes.items():
        info.directors = [names[d] for d in ds if names.get(d)]
        out[key] = info
    return out


def series_groups(conn: sqlite3.Connection, retry: bool = False) -> list[sqlite3.Row]:
    """Franchise groups made only of episodes that have not been matched (or, with `retry`, were unsure)."""
    cond = "(g.external_id IS NULL OR g.external_id = '')" if retry else "g.external_id IS NULL"
    return conn.execute(
        f"""SELECT g.id, g.name FROM groups g WHERE g.kind = 'franchise' AND {cond}
            AND EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = g.id)
            AND NOT EXISTS (SELECT 1 FROM group_members gm JOIN films f ON f.id = gm.film_id
                            WHERE gm.group_id = g.id AND f.episode IS NULL)"""
    ).fetchall()


def apply_series(
    conn: sqlite3.Connection, group_id: int, c: Candidate, episodes: dict[tuple[int, int], EpisodeInfo]
) -> int:
    """Record the show's match and give each episode its title, air year and directors.

    Returns how many episodes were found in `episodes`. Owner and NFO values are never overwritten.
    """
    found = 0
    with Tx(conn):
        conn.execute("UPDATE groups SET external_id = ? WHERE id = ?", (c.id, group_id))
        rows = conn.execute(
            """SELECT f.id, f.season, f.episode FROM group_members gm JOIN films f ON f.id = gm.film_id
               WHERE gm.group_id = ? AND f.episode IS NOT NULL""",
            (group_id,),
        ).fetchall()
        for r in rows:
            info = episodes.get((r["season"], r["episode"]))
            found += info is not None
            if info:
                metadata.apply(conn, r["id"], {"episode_title": info.title, "year": info.year}, "online")
            names = (info.directors if info else []) or c.directors
            if names:
                metadata.set_memberships(conn, r["id"], "director", names, "online")
    return found


def unmatch_series(conn: sqlite3.Connection, group_id: int) -> None:
    """Forget the show's match; like `unmatch`, values it set stay until a rescan refreshes them."""
    with Tx(conn):
        conn.execute("UPDATE groups SET external_id = NULL WHERE id = ?", (group_id,))
        for r in conn.execute(
            """SELECT f.id, f.provenance FROM group_members gm JOIN films f ON f.id = gm.film_id
               WHERE gm.group_id = ?""",
            (group_id,),
        ).fetchall():
            prov = {k: v for k, v in json.loads(r["provenance"] or "{}").items() if v != "online"}
            conn.execute("UPDATE films SET provenance = ? WHERE id = ?", (json.dumps(prov), r["id"]))
            conn.execute(
                "UPDATE group_members SET source = 'filename' WHERE film_id = ? AND source = 'online'",
                (r["id"],),
            )


def apply(conn: sqlite3.Connection, film_id: int, c: Candidate) -> None:
    with Tx(conn):
        metadata.apply(
            conn, film_id, {"title": c.title, "original_title": c.original_title, "year": c.year}, "online"
        )
        if c.directors:
            metadata.set_memberships(conn, film_id, "director", c.directors, "online")
        conn.execute("UPDATE films SET external_id = ? WHERE id = ?", (c.id, film_id))


def unmatch(conn: sqlite3.Connection, film_id: int) -> None:
    """Forget the match; values it set stay until a rescan refreshes them from the files."""
    with Tx(conn):
        film = conn.execute("SELECT provenance FROM films WHERE id = ?", (film_id,)).fetchone()
        prov = {k: v for k, v in json.loads(film["provenance"] or "{}").items() if v != "online"}
        conn.execute(
            "UPDATE films SET external_id = NULL, provenance = ? WHERE id = ?", (json.dumps(prov), film_id)
        )
        conn.execute(
            "UPDATE group_members SET source = 'filename' WHERE film_id = ? AND source = 'online'", (film_id,)
        )


# ── Matching the whole catalog in the background ─────────────────────────────────────────────────


@dataclass
class Progress:
    running: bool = False
    total: int = 0
    done: int = 0
    matched: int = 0
    unsure: int = 0
    error: str | None = None


_progress = Progress()
_lock = threading.Lock()


def progress() -> dict:
    return asdict(_progress)


def match_all(connect, retry: bool = False, ids: list[int] | None = None) -> bool:
    """Match unmatched films and shows in a background thread; False if one runs already.

    Episodes are matched through their show (one item each in the progress). A film or show with no
    clear match is marked as tried (external_id = '') so automatic runs skip it; `retry` tries those
    again. The owner can pick a candidate on the film or series page instead.
    """
    global _progress
    with _lock:
        if _progress.running:
            return False
        _progress = Progress(running=True)

    def run() -> None:
        conn = connect()
        try:
            sql = "SELECT id, title, year FROM films WHERE episode IS NULL AND (external_id IS NULL"
            sql += " OR external_id = '')" if retry else ")"
            if ids is not None:
                sql += f" AND id IN ({','.join(str(int(i)) for i in ids) or 'NULL'})"
            rows = conn.execute(sql).fetchall()
            shows = series_groups(conn, retry) if ids is None else []
            _progress.total = len(rows) + len(shows)
            for i, r in enumerate(rows):
                if i:
                    time.sleep(1.0)  # be gentle with a free public service
                try:
                    cand = best(search(r["title"], r["year"]))
                except OnlineError as exc:
                    _progress.error = str(exc)
                    return
                if cand:
                    apply(conn, r["id"], cand)
                    _progress.matched += 1
                else:
                    conn.execute("UPDATE films SET external_id = '' WHERE id = ?", (r["id"],))
                    _progress.unsure += 1
                _progress.done += 1
            for i, g in enumerate(shows):
                if i or rows:
                    time.sleep(1.0)
                try:
                    pick = resolve_series(search_series(g["name"]), local_episode_keys(conn, g["id"]))
                    cand = pick[0] if pick else None
                    if pick:
                        apply_series(conn, g["id"], pick[0], pick[1])
                except OnlineError as exc:
                    _progress.error = str(exc)
                    return
                if cand:
                    _progress.matched += 1
                else:
                    conn.execute("UPDATE groups SET external_id = '' WHERE id = ?", (g["id"],))
                    _progress.unsure += 1
                _progress.done += 1
        finally:
            _progress.running = False
            conn.close()

    threading.Thread(target=run, name="chiaro-match", daemon=True).start()
    return True

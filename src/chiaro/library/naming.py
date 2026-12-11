"""Guess a film's title and year from file and folder names.

Handles the common scene/library conventions::

    The.Brutalist.2024.1080p.WEBRip.x265-GROUP.mp4      → "The Brutalist", 2024
    Harry Potter and the Prisoner of Azkaban (2004)/…   → "Harry Potter and the Prisoner of Azkaban", 2004
    2001 - A Space Odyssey (1968) [Remastered].mkv      → "2001 - A Space Odyssey", 1968
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from datetime import date

VIDEO_EXTENSIONS = {".mkv", ".mp4", ".m4v", ".mov", ".avi", ".wmv", ".ts", ".m2ts", ".webm", ".mpg", ".mpeg"}

_RELEASE_TOKENS = re.compile(
    r"""\b(
        2160p|1080p|1080i|720p|576p|480p|4k|uhd|hdr10\+?|hdr|dv|dolby[ .]?vision|sdr|10bit|8bit|
        blu-?ray|bdrip|brrip|bdremux|remux|web-?dl|web-?rip|webrip|web|hdtv|dvdrip|dvd|hdrip|
        x264|x265|h\.?264|h\.?265|hevc|avc|av1|xvid|divx|
        aac\d?(\.\d)?|ac3|eac3|dts(-hd)?|truehd|atmos|flac|ddp?\d?(\.\d)?|5\.1|7\.1|2\.0|
        proper|repack|extended|unrated|remastered|criterion|imax|directors[ .]cut|multi|subbed|
        yts(\.mx|\.am)?|yify|rarbg|amzn|nf|hmax|dsnp|atvp|master
    )\b""",
    re.IGNORECASE | re.VERBOSE,
)
_YEAR = re.compile(r"(?<![0-9])(18[89]\d|19\d\d|20\d\d)(?![0-9])")
_BRACKETS = re.compile(r"\[[^\]]*\]|\{[^}]*\}")
_SEPARATORS = re.compile(r"[._]+")
_SPACES = re.compile(r"\s+")
_TRAILING = re.compile(r"[\s\-–(\[]+$")


@dataclass(frozen=True)
class ParsedName:
    title: str
    year: int | None


def _valid_year(y: int) -> bool:
    return 1878 <= y <= date.today().year + 2


def parse_name(name: str) -> ParsedName:
    """Parse a file stem or folder name. Returns an empty title when nothing usable remains."""
    raw = _BRACKETS.sub(" ", name)
    # Parenthesized year is the strongest signal: "Title (2004)".
    m = re.search(r"\((18[89]\d|19\d\d|20\d\d)\)", raw)
    year: int | None = None
    if m and _valid_year(int(m.group(1))):
        year = int(m.group(1))
        title_part = raw[: m.start()]
    else:
        text = _SEPARATORS.sub(" ", raw)
        # The last plausible year that is followed by release tokens or the end ends the title;
        # skip a year at position 0 so "2001 A Space Odyssey 1968" keeps "2001" in the title.
        candidates = [mm for mm in _YEAR.finditer(text) if mm.start() > 0 and _valid_year(int(mm.group(1)))]
        if candidates:
            chosen = candidates[-1]
            year = int(chosen.group(1))
            title_part = text[: chosen.start()]
        else:
            tok = _RELEASE_TOKENS.search(text)
            title_part = text[: tok.start()] if tok else text
    title = _SEPARATORS.sub(" ", title_part)
    tok = _RELEASE_TOKENS.search(title)
    if tok and tok.start() > 0:
        title = title[: tok.start()]
    title = _TRAILING.sub("", _SPACES.sub(" ", title)).strip(" -–")
    return ParsedName(title=title, year=year)


@dataclass(frozen=True)
class Episode:
    show: str
    season: int
    episode: int
    year: int | None

    @property
    def title(self) -> str:
        return f"{self.show} S{self.season:02d}E{self.episode:02d}"


_EPISODE = re.compile(
    r"(?<![a-z0-9])s(\d{1,2})[ ._-]?e(\d{1,3})(?![0-9])|(?<![0-9a-z])(\d{1,2})x(\d{2,3})(?![0-9])",
    re.IGNORECASE,
)


def parse_episode(name: str) -> Episode | None:
    """'A.Knight.of.the.Seven.Kingdoms.S01E02.1080p' → Episode('A Knight of the Seven Kingdoms', 1, 2)."""
    m = _EPISODE.search(name)
    if not m or m.start() == 0:
        return None
    season, episode = (int(m.group(1)), int(m.group(2))) if m.group(1) else (int(m.group(3)), int(m.group(4)))
    head = parse_name(name[: m.start()])
    if not head.title:
        return None
    return Episode(head.title, season, episode, head.year)


_ARTICLES = ("the ", "a ", "an ")


def sort_title(title: str) -> str:
    t = title.casefold().strip()
    for a in _ARTICLES:
        if t.startswith(a) and len(t) > len(a):
            return t[len(a) :]
    return t


def normalize(title: str) -> str:
    """Key used to match the same film across files: case-, accent- and punctuation-insensitive."""
    plain = "".join(ch for ch in unicodedata.normalize("NFKD", title) if not unicodedata.combining(ch))
    return re.sub(r"[^0-9a-z]+", "", plain.casefold())


# Packaging words stripped from the *ends* of a collection folder name ("Saga"/"Series" are often
# part of the franchise's real name, e.g. "The Twilight Saga", so they are kept).
_PACKAGING = re.compile(
    r"(^|\s)(the\s+)?(complete|ultimate|collection|trilogy|quadrilogy|pentalogy|hexalogy|anthology|"
    r"box\s?set|boxset|films|movies|\d+[-\s]?film|\d+[-\s]?movie)\s*$",
    re.IGNORECASE,
)
_LEADING = re.compile(r"^(the\s+)?(complete|ultimate)\s+", re.IGNORECASE)


def franchise_name(folder: str) -> str:
    """'Harry Potter Collection (2001-2011) [1080p]' → 'Harry Potter'."""
    text = _BRACKETS.sub(" ", folder)
    text = re.sub(r"\(?\b(18|19|20)\d\d\s*[-–]\s*((18|19|20)?\d\d)?\b\)?", " ", text)
    text = _SEPARATORS.sub(" ", text)
    tok = _RELEASE_TOKENS.search(text)
    if tok and tok.start() > 0:
        text = text[: tok.start()]
    text = _TRAILING.sub("", _SPACES.sub(" ", text)).strip(" -–:")
    cleaned = text
    while True:
        shorter = _PACKAGING.sub("", cleaned).strip(" -–:")
        if shorter == cleaned:
            break
        cleaned = shorter
    cleaned = _LEADING.sub("", cleaned).strip(" -–:")
    return cleaned or text


EXTRAS_FOLDERS = {
    "extras", "featurettes", "behind the scenes", "deleted scenes", "interviews", "scenes", "shorts",
    "trailers", "sample", "samples", "bonus", "specials", "other", "subs", "subtitles",
}  # fmt: skip
_SAMPLE_FILE = re.compile(r"(^|[\s._\-\[(])(sample|trailer|teaser|featurette)([\s._\-\])]|$)", re.IGNORECASE)


def ignore_reason(rel_parts: tuple[str, ...]) -> str | None:
    """Path-based ignore rules (duration is checked later, after probing)."""
    *folders, filename = rel_parts
    if filename.startswith("."):
        return "hidden"
    if any(f.casefold() in EXTRAS_FOLDERS or f.startswith(".") for f in folders):
        return "extras"
    stem = filename.rsplit(".", 1)[0]
    if _SAMPLE_FILE.search(stem):
        return "sample"
    return None

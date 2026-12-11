from __future__ import annotations

import sys
from dataclasses import dataclass
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent))

import demo
from synth import Shot, SynthFilm, make

from chiaro import db
from chiaro.analysis import pipeline
from chiaro.catalog import libraries
from chiaro.library import scanner
from chiaro.settings import Settings

TEST_SETTINGS = Settings(min_duration_s=10, deep_auto=True)


@pytest.fixture
def data_dir(tmp_path: Path) -> Path:
    d = tmp_path / "data"
    d.mkdir()
    return d


@pytest.fixture
def conn(data_dir: Path):
    c = db.connect(data_dir)
    TEST_SETTINGS.save(c)
    yield c
    c.close()


# Known-color film: three shots with letterbox bars and end credits.
KNOWN = SynthFilm(
    shots=[Shot("#3a6ea5", 24), Shot("#c8553d", 24), Shot("#e9d8a6", 24)],
    bars=22,
    credits_s=30,
)


@pytest.fixture(scope="session")
def known_film(tmp_path_factory) -> tuple[Path, SynthFilm]:
    root = tmp_path_factory.mktemp("known")
    path = make(root / "Known Colors (2001)" / "Known.Colors.2001.1080p.mkv", KNOWN)
    return path, KNOWN


@dataclass
class Library:
    root: Path
    data_dir: Path
    films: dict[str, Path]

    def connect(self):
        return db.connect(self.data_dir)


@pytest.fixture(scope="session")
def analyzed_library(tmp_path_factory) -> Library:
    """The demo collection, scanned and analyzed at both tiers (shared, read-only for tests)."""
    root = tmp_path_factory.mktemp("demo-lib")
    data_dir = tmp_path_factory.mktemp("demo-data")
    films = demo.build(root)
    c = db.connect(data_dir)
    TEST_SETTINGS.save(c)
    libraries.add(c, root)
    scanner.scan(c, TEST_SETTINGS)
    media = [r["primary_media_id"] for r in c.execute("SELECT primary_media_id FROM films")]
    for mid in media:
        pipeline.run(data_dir, mid, "survey")
        pipeline.run(data_dir, mid, "deep")
    c.close()
    return Library(root=root, data_dir=data_dir, films=films)


@pytest.fixture(scope="session")
def client(analyzed_library):
    from fastapi.testclient import TestClient

    from chiaro.api.app import create_app

    app = create_app(analyzed_library.data_dir, start_runner=False)
    with TestClient(app) as c:
        yield c


def film_id(conn, title: str) -> int:
    return conn.execute("SELECT id FROM films WHERE title = ?", (title,)).fetchone()[0]


@pytest.fixture
def scratch_client(analyzed_library, tmp_path):
    """A client on a private copy of the analyzed catalog, for tests that change it."""
    import shutil

    from fastapi.testclient import TestClient

    from chiaro.api.app import create_app

    data = tmp_path / "data"
    src = analyzed_library.connect()
    src.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    src.close()
    shutil.copytree(analyzed_library.data_dir, data)
    app = create_app(data, start_runner=False)
    with TestClient(app) as c:
        yield c

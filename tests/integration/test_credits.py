"""Ground truth for end-credit detection: a dark night scene right before the credits is film, not
credits (it was swallowed whole when the darkness bar was a median lightness of 15)."""

import json

import pytest
from conftest import TEST_SETTINGS
from synth import Shot, SynthFilm, make

from chiaro.analysis import pipeline
from chiaro.catalog import libraries
from chiaro.library import scanner

NIGHT = "#05070b"  # OKLab L ≈ 0.13: dark like a night exterior, but not black and not credits

FILM = SynthFilm(
    shots=[Shot("#3a6ea5", 30), Shot("#c8553d", 30), Shot("#e9d8a6", 30), Shot(NIGHT, 25)],
    credits_s=30,
)


@pytest.fixture(scope="module")
def night_film(tmp_path_factory):
    root = tmp_path_factory.mktemp("night")
    return make(root / "Night Ending (2003)" / "Night.Ending.2003.1080p.mkv", FILM)


@pytest.mark.parametrize("tier", ["survey", "deep"])
def test_dark_last_scene_is_not_credits(night_film, data_dir, conn, tier):
    libraries.add(conn, night_film.parent.parent)
    scanner.scan(conn, TEST_SETTINGS)
    media_id = conn.execute("SELECT id FROM media_files").fetchone()[0]
    analysis_id = pipeline.run(data_dir, media_id, tier)
    row = conn.execute("SELECT excluded FROM analyses WHERE id = ?", (analysis_id,)).fetchone()
    credits_start = json.loads(row["excluded"])["credits_start"]
    picture_s = sum(s.seconds for s in FILM.shots)
    assert credits_start == pytest.approx(picture_s, abs=2.5)

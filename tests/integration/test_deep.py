"""US10: the deep tier finds cuts and adds editing metrics (SC-007: cuts within 0.5 s)."""

import json

import numpy as np
from conftest import TEST_SETTINGS, film_id

from chiaro.analysis import pipeline
from chiaro.catalog import libraries
from chiaro.library import scanner


def test_deep_detects_known_cuts(known_film, data_dir, conn):
    path, film = known_film
    libraries.add(conn, path.parent.parent)
    scanner.scan(conn, TEST_SETTINGS)
    media_id = conn.execute("SELECT id FROM media_files").fetchone()[0]
    pipeline.run(data_dir, media_id, "survey")
    deep = pipeline.run(data_dir, media_id, "deep")
    row = conn.execute("SELECT * FROM analyses WHERE id = ?", (deep,)).fetchone()
    cuts = np.array(json.loads(row["summary_json"])["cuts"])
    truth = np.array(film.cut_times[: len(film.shots) - 1])  # cuts between picture shots
    for t in truth:
        assert np.abs(cuts - t).min() <= 0.5, (t, cuts)
    values = {
        r["metric"]: r["value"]
        for r in conn.execute("SELECT * FROM measurements WHERE analysis_id = ?", (deep,))
    }
    assert values["cut_rate"] > 0
    assert values["shot_length"] == np.float64(values["shot_length"])
    # Deep supersedes survey as the current analysis.
    current = conn.execute(
        "SELECT current_analysis_id FROM media_files WHERE id = ?", (media_id,)
    ).fetchone()[0]
    assert current == deep


def test_deep_and_survey_agree_on_look(analyzed_library):
    conn = analyzed_library.connect()
    fid = film_id(conn, "Harbor Lights")
    media = conn.execute("SELECT primary_media_id FROM films WHERE id = ?", (fid,)).fetchone()[0]
    by_tier = {}
    for a in conn.execute("SELECT id, tier FROM analyses WHERE media_id = ? AND status = 'done'", (media,)):
        by_tier[a["tier"]] = {
            r["metric"]: r["value"]
            for r in conn.execute("SELECT * FROM measurements WHERE analysis_id = ?", (a["id"],))
        }
    for metric in ("brightness", "saturation", "warmth"):
        assert abs(by_tier["survey"][metric] - by_tier["deep"][metric]) < 2.0, metric


def test_moods_and_still_palettes_match_known_shots(tmp_path_factory, data_dir, conn):
    """Alternating red and blue shots (40% / 60% of the runtime): two moods, red- and blue-ish."""
    from synth import Shot, SynthFilm, make

    film = SynthFilm(
        shots=[Shot("#d02020", 10), Shot("#2040d0", 15), Shot("#d02020", 10), Shot("#2040d0", 15)]
    )
    path = make(tmp_path_factory.mktemp("rb") / "Red Blue (2002)" / "Red.Blue.2002.mkv", film)
    libraries.add(conn, path.parent.parent)
    scanner.scan(conn, TEST_SETTINGS)
    media_id = conn.execute("SELECT id FROM media_files").fetchone()[0]
    for tier in ("survey", "deep"):
        pipeline.run(data_dir, media_id, tier)
    row = conn.execute("SELECT * FROM analyses WHERE media_id = ? AND tier = 'deep'", (media_id,)).fetchone()
    looks = pipeline.load_looks(data_dir, row["artifact_dir"])
    found = looks["moods"]["moods"]
    assert len(found) == 2
    assert [m["share"] for m in found] == sorted((m["share"] for m in found), reverse=True)
    blue, red = found  # 60% blue, 40% red
    assert abs(blue["share"] - 60) < 8 and abs(red["share"] - 40) < 8
    assert "blue" in blue["name"] or "azure" in blue["name"] or "violet" in blue["name"]
    assert "red" in red["name"] or "rose" in red["name"] or "orange" in red["name"]
    for m in found:
        assert len(m["series"]) == looks["moods"]["bins"] and 0 < len(m["palette"]) <= 5
    total = np.sum([m["series"] for m in found], axis=0)
    assert np.allclose(total[total > 0], 1, atol=0.01)
    # A mood peaks inside one of its own shots.
    assert 10 < blue["peak"] < 25 or 35 < blue["peak"] < 50
    assert 0 < red["peak"] < 10 or 25 < red["peak"] < 35

    # Stills inside a red shot get a red-dominant palette, blue shots a blue-dominant one.
    stills = looks["still_palettes"]
    assert stills
    for s in stills:
        in_red = s["t"] < 10 or 25 <= s["t"] < 35
        in_blue = 12 <= s["t"] < 23 or 37 <= s["t"] < 48
        top = s["palette"][0]["name"]
        if in_red:
            assert any(w in top for w in ("red", "rose", "orange")), (s["t"], top)
        if in_blue:
            assert any(w in top for w in ("blue", "azure", "violet")), (s["t"], top)

    # The current analysis version is what the catalog serves.
    assert row["version"] == pipeline.VERSIONS["deep"] == 1
